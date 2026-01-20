#!/usr/bin/env bun
/**
 * Standalone review server
 *
 * Serves the review web UI and provides APIs for loading local transcripts.
 * OpenAPI spec available at /openapi.json
 *
 * Usage:
 *   bun run packages/review/src/standalone.ts
 *   bun run packages/review/src/standalone.ts --port 8800
 *   bun run packages/review/src/standalone.ts --claude ~/.claude/projects
 */

import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import { serveStatic } from "hono/bun";
import { cors } from "hono/cors";
import { readFile, stat, realpath } from "fs/promises";
import { join, basename, dirname, resolve, relative, isAbsolute } from "path";
import { parseArgs } from "util";

import {
  parseEntries,
  scanTranscripts,
  scanAllTranscripts,
  detectAgentFromPath,
  type AgentType,
  type UnifiedTranscript
} from "@agentwatch/parsing";

import { redactTranscript, prepareTranscript, type RedactionConfig } from "./redaction.js";
import { buildRiskSummary } from "./risk.js";
import {
  ErrorResponseSchema,
  HealthResponseSchema,
  TranscriptsListResponseSchema,
  TranscriptEntriesResponseSchema,
  TranscriptByPathRequestSchema,
  TranscriptByPathResponseSchema,
  PrepareRequestSchema,
  PrepareResponseSchema,
  RedactRequestSchema,
  RedactResponseSchema,
  RiskRequestSchema,
  RiskResponseSchema
} from "./api-schemas.js";

// Parse CLI arguments
const { values: args } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    port: { type: "string", short: "p", default: "8800" },
    claude: { type: "string", default: "~/.claude/projects" },
    codex: { type: "string", default: "~/.codex/sessions" },
    gemini: { type: "string", default: "~/.gemini/tmp" },
    cors: { type: "string" },
    "cors-any": { type: "boolean" },
    "allow-any-path": { type: "boolean" },
    help: { type: "boolean", short: "h" }
  },
  allowPositionals: false
});

if (args.help) {
  console.log(`
Standalone Review Server

Usage:
  bun run packages/review/src/standalone.ts [options]

Options:
  -p, --port <port>     Port to listen on (default: 8800)
  --claude <path>       Claude transcripts directory (default: ~/.claude/projects)
  --codex <path>        Codex transcripts directory (default: ~/.codex/sessions)
  --gemini <path>       Gemini transcripts directory (default: ~/.gemini/tmp)
  --cors <origins>      Comma-separated CORS allowlist origins
  --cors-any            Allow any origin via CORS (unsafe)
  --allow-any-path      Allow reading any local path (unsafe)
  -h, --help            Show this help message

Examples:
  bun run packages/review/src/standalone.ts
  bun run packages/review/src/standalone.ts --port 9000
  bun run packages/review/src/standalone.ts --claude ~/my-claude-projects
`);
  process.exit(0);
}

const PORT = parseInt(args.port ?? "8800", 10);
const AGENT_PATHS: Record<string, string> = {
  claude: args.claude ?? "~/.claude/projects",
  codex: args.codex ?? "~/.codex/sessions",
  gemini: args.gemini ?? "~/.gemini/tmp"
};
const ALLOW_ANY_PATH = Boolean(args["allow-any-path"]);
const CORS_ANY = Boolean(args["cors-any"]);
const CORS_ORIGINS =
  typeof args.cors === "string"
    ? args.cors
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean)
    : [];

// Expand ~ to home directory
function expandHome(path: string): string {
  if (path.startsWith("~/")) {
    return join(process.env.HOME ?? "", path.slice(2));
  }
  return path;
}

const AGENT_ROOTS: Record<string, string> = Object.fromEntries(
  Object.entries(AGENT_PATHS).map(([agent, path]) => [
    agent,
    resolve(expandHome(path))
  ])
);

function isPathWithin(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

async function resolveAllowedPath(filePath: string): Promise<string> {
  const expanded = expandHome(filePath);
  const resolved = resolve(expanded);
  if (ALLOW_ANY_PATH) return resolved;

  // Resolve symlinks to prevent path traversal attacks
  // Reject if realpath fails (file doesn't exist or permission denied)
  let targetPath: string;
  try {
    targetPath = await realpath(resolved);
  } catch {
    throw new Error("path_not_allowed");
  }

  const roots = Object.values(AGENT_ROOTS).filter(Boolean);
  for (const root of roots) {
    // For roots, fall back to the original path if realpath fails
    // (root dir may not exist yet, which is fine)
    const rootPath = await realpath(root).catch(() => root);
    if (isPathWithin(rootPath, targetPath)) {
      return resolved;
    }
  }

  throw new Error("path_not_allowed");
}

// Create app with OpenAPI support
const app = new OpenAPIHono();

// Enable CORS only when explicitly configured
if (CORS_ANY) {
  app.use("*", cors());
} else if (CORS_ORIGINS.length > 0) {
  const allowed = new Set(CORS_ORIGINS);
  app.use(
    "*",
    cors({
      origin: (origin) => {
        if (!origin) return "";
        return allowed.has(origin) ? origin : "";
      }
    })
  );
}

// ============================================================================
// Route Definitions
// ============================================================================

const healthRoute = createRoute({
  method: "get",
  path: "/api/health",
  tags: ["Health"],
  summary: "Health check",
  responses: {
    200: {
      description: "Server is healthy",
      content: { "application/json": { schema: HealthResponseSchema } }
    }
  }
});

const transcriptsListRoute = createRoute({
  method: "get",
  path: "/api/transcripts",
  tags: ["Transcripts"],
  summary: "List all transcripts",
  description: "Scans configured directories and returns all discovered transcripts sorted by modification time",
  responses: {
    200: {
      description: "List of transcripts",
      content: { "application/json": { schema: TranscriptsListResponseSchema } }
    },
    500: {
      description: "Server error",
      content: { "application/json": { schema: ErrorResponseSchema } }
    }
  }
});

const transcriptByPathRoute = createRoute({
  method: "post",
  path: "/api/transcripts/by-path",
  tags: ["Transcripts"],
  summary: "Get transcript by path",
  description: "Load a transcript from an arbitrary file path (subject to path restrictions)",
  request: {
    body: {
      content: { "application/json": { schema: TranscriptByPathRequestSchema } }
    }
  },
  responses: {
    200: {
      description: "Transcript entries",
      content: { "application/json": { schema: TranscriptByPathResponseSchema } }
    },
    400: {
      description: "Invalid request",
      content: { "application/json": { schema: ErrorResponseSchema } }
    },
    403: {
      description: "Path not allowed",
      content: { "application/json": { schema: ErrorResponseSchema } }
    },
    500: {
      description: "Server error",
      content: { "application/json": { schema: ErrorResponseSchema } }
    }
  }
});

const prepareRoute = createRoute({
  method: "post",
  path: "/api/review/prepare",
  tags: ["Review"],
  summary: "Prepare transcript for review",
  description: "Generates a side-by-side preview of original vs redacted content with field analysis",
  request: {
    body: {
      content: { "application/json": { schema: PrepareRequestSchema } }
    }
  },
  responses: {
    200: {
      description: "Preparation result with previews",
      content: { "application/json": { schema: PrepareResponseSchema } }
    },
    400: {
      description: "Invalid request",
      content: { "application/json": { schema: ErrorResponseSchema } }
    },
    403: {
      description: "Path not allowed",
      content: { "application/json": { schema: ErrorResponseSchema } }
    },
    500: {
      description: "Server error",
      content: { "application/json": { schema: ErrorResponseSchema } }
    }
  }
});

const redactRoute = createRoute({
  method: "post",
  path: "/api/review/redact",
  tags: ["Review"],
  summary: "Redact transcript",
  description: "Performs full redaction and returns the redacted content with a detailed report",
  request: {
    body: {
      content: { "application/json": { schema: RedactRequestSchema } }
    }
  },
  responses: {
    200: {
      description: "Redacted content and report",
      content: { "application/json": { schema: RedactResponseSchema } }
    },
    400: {
      description: "Invalid request",
      content: { "application/json": { schema: ErrorResponseSchema } }
    },
    403: {
      description: "Path not allowed",
      content: { "application/json": { schema: ErrorResponseSchema } }
    },
    500: {
      description: "Server error",
      content: { "application/json": { schema: ErrorResponseSchema } }
    }
  }
});

const riskRoute = createRoute({
  method: "post",
  path: "/api/review/risk",
  tags: ["Review"],
  summary: "Analyze transcript risk",
  description: "Evaluates the risk level of a transcript based on detected sensitive patterns",
  request: {
    body: {
      content: { "application/json": { schema: RiskRequestSchema } }
    }
  },
  responses: {
    200: {
      description: "Risk analysis result",
      content: { "application/json": { schema: RiskResponseSchema } }
    },
    400: {
      description: "Invalid request",
      content: { "application/json": { schema: ErrorResponseSchema } }
    },
    403: {
      description: "Path not allowed",
      content: { "application/json": { schema: ErrorResponseSchema } }
    },
    500: {
      description: "Server error",
      content: { "application/json": { schema: ErrorResponseSchema } }
    }
  }
});

// ============================================================================
// Route Handlers
// ============================================================================

app.openapi(healthRoute, (c) => {
  return c.json({ ok: true as const, service: "review-standalone" }, 200);
});

app.openapi(transcriptsListRoute, async (c) => {
  try {
    const { transcripts, stats } = await scanAllTranscripts(AGENT_ROOTS);
    transcripts.sort((a, b) => b.modifiedAt - a.modifiedAt);

    return c.json({
      ok: true as const,
      transcripts,
      stats,
      paths: AGENT_PATHS
    }, 200);
  } catch (error) {
    return c.json({
      ok: false as const,
      error: error instanceof Error ? error.message : String(error)
    }, 500);
  }
});

// Note: transcriptEntriesRoute uses path params which require special handling
// Using standard Hono route for this endpoint due to complex param parsing
app.get("/api/transcripts/:agent/:id", async (c) => {
  try {
    const agent = c.req.param("agent") as AgentType;
    const id = decodeURIComponent(c.req.param("id"));
    const offset = parseInt(c.req.query("offset") ?? "0", 10);
    const limit = parseInt(c.req.query("limit") ?? "500", 10);

    const basePath = AGENT_ROOTS[agent];
    if (!basePath) {
      return c.json({ ok: false, error: "Unknown agent type" }, 400);
    }
    const transcripts = await scanTranscripts(basePath, agent);
    const transcript = transcripts.find(t => t.id === `${agent}:${id}` || t.name === id);

    if (!transcript) {
      return c.json({ ok: false, error: "Transcript not found" }, 404);
    }

    const { entries, total } = await parseEntries(transcript.path, agent, { offset, limit });

    return c.json({
      ok: true,
      transcript,
      entries,
      total,
      offset,
      limit
    });
  } catch (error) {
    return c.json({
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }, 500);
  }
});

app.openapi(transcriptByPathRoute, async (c) => {
  try {
    const body = c.req.valid("json");
    const { path: filePath, offset = 0, limit = 500 } = body;

    let expandedPath: string;
    try {
      expandedPath = await resolveAllowedPath(filePath);
    } catch {
      return c.json(
        { ok: false as const, error: "Path not within allowed transcript directories" },
        403
      );
    }
    const agent = detectAgentFromPath(expandedPath);

    if (!agent) {
      return c.json({ ok: false as const, error: "Could not detect agent type from path" }, 400);
    }

    const { entries, total } = await parseEntries(expandedPath, agent, { offset, limit });

    return c.json({
      ok: true as const,
      path: expandedPath,
      agent,
      entries,
      total,
      offset,
      limit
    }, 200);
  } catch (error) {
    return c.json({
      ok: false as const,
      error: error instanceof Error ? error.message : String(error)
    }, 500);
  }
});

app.openapi(prepareRoute, async (c) => {
  try {
    const body = c.req.valid("json");
    const {
      path: filePath,
      config = { redactSecrets: true, redactPii: true, redactPaths: true },
      stripFields = [],
      previewLines = 50,
      previewChars = 10000,
      rawPreviewLimit = 50000
    } = body;

    let expandedPath: string;
    try {
      expandedPath = await resolveAllowedPath(filePath);
    } catch {
      return c.json(
        { ok: false as const, error: "Path not within allowed transcript directories" },
        403
      );
    }
    const result = await prepareTranscript(
      expandedPath,
      config as RedactionConfig,
      stripFields,
      previewLines,
      previewChars,
      rawPreviewLimit
    );

    return c.json({ ok: true as const, ...result }, 200);
  } catch (error) {
    return c.json({
      ok: false as const,
      error: error instanceof Error ? error.message : String(error)
    }, 500);
  }
});

app.openapi(redactRoute, async (c) => {
  try {
    const body = c.req.valid("json");
    const {
      path: filePath,
      config = { redactSecrets: true, redactPii: true, redactPaths: true },
      stripFields = []
    } = body;

    let expandedPath: string;
    try {
      expandedPath = await resolveAllowedPath(filePath);
    } catch {
      return c.json(
        { ok: false as const, error: "Path not within allowed transcript directories" },
        403
      );
    }
    const { lines, report } = await redactTranscript(
      expandedPath,
      config as RedactionConfig,
      stripFields
    );

    return c.json({
      ok: true as const,
      redactedContent: lines.join("\n"),
      lineCount: lines.length,
      report
    }, 200);
  } catch (error) {
    return c.json({
      ok: false as const,
      error: error instanceof Error ? error.message : String(error)
    }, 500);
  }
});

app.openapi(riskRoute, async (c) => {
  try {
    const body = c.req.valid("json");
    const {
      path: filePath,
      thresholds = { secrets: 1, pii: 3, paths: 5 },
      maxPreviewLines = 100
    } = body;

    let expandedPath: string;
    try {
      expandedPath = await resolveAllowedPath(filePath);
    } catch {
      return c.json(
        { ok: false as const, error: "Path not within allowed transcript directories" },
        403
      );
    }
    const fileStats = await stat(expandedPath);
    const agent = detectAgentFromPath(expandedPath) ?? "custom";

    const transcript = {
      id: `${agent}:${basename(expandedPath)}`,
      agent: agent as AgentType,
      path: expandedPath,
      name: basename(expandedPath),
      projectDir: dirname(expandedPath),
      modifiedAt: fileStats.mtimeMs,
      sizeBytes: fileStats.size,
      messageCount: null,
      startTime: null,
      endTime: null
    };

    const summary = await buildRiskSummary(transcript, thresholds, maxPreviewLines);

    return c.json({ ok: true as const, summary }, 200);
  } catch (error) {
    return c.json({
      ok: false as const,
      error: error instanceof Error ? error.message : String(error)
    }, 500);
  }
});

// ============================================================================
// OpenAPI Spec Endpoint
// ============================================================================

app.doc("/openapi.json", {
  openapi: "3.1.0",
  info: {
    title: "Agentwatch Review API",
    version: "0.1.0",
    description: "API for reviewing, redacting, and analyzing AI agent transcripts"
  },
  servers: [
    { url: `http://localhost:${PORT}`, description: "Local development server" }
  ]
});

// ============================================================================
// Static Files & SPA Fallback
// ============================================================================

const webDir = join(import.meta.dir, "..", "web");
app.use("/*", serveStatic({ root: webDir }));

app.get("*", async (c) => {
  const indexPath = join(webDir, "index.html");
  try {
    const content = await readFile(indexPath, "utf-8");
    return c.html(content);
  } catch {
    return c.text("Not found", 404);
  }
});

// ============================================================================
// Start Server
// ============================================================================

console.log(`
┌─────────────────────────────────────────────────────────┐
│                                                         │
│   Agentwatch Review Server                              │
│                                                         │
│   URL: http://localhost:${PORT}                           │
│   OpenAPI: http://localhost:${PORT}/openapi.json          │
│                                                         │
│   Transcript Paths:                                     │
│   • Claude: ${AGENT_ROOTS.claude.padEnd(40)}│
│   • Codex:  ${AGENT_ROOTS.codex.padEnd(40)}│
│   • Gemini: ${AGENT_ROOTS.gemini.padEnd(40)}│
│                                                         │
└─────────────────────────────────────────────────────────┘
`);

export default {
  port: PORT,
  fetch: app.fetch
};
