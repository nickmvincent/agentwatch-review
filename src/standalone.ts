#!/usr/bin/env bun
/**
 * Standalone review server
 *
 * Serves the review web UI and provides APIs for loading local transcripts.
 *
 * Usage:
 *   bun run packages/review/src/standalone.ts
 *   bun run packages/review/src/standalone.ts --port 8800
 *   bun run packages/review/src/standalone.ts --claude ~/.claude/projects
 */

import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { cors } from "hono/cors";
import { readFile, stat } from "fs/promises";
import { join, basename, dirname } from "path";
import { parseArgs } from "util";

import {
  parseEntries,
  scanTranscripts,
  scanAllTranscripts,
  detectAgentFromPath,
  type AgentType,
  type UnifiedTranscript
} from "@agentwatch/parsing";

import { redactTranscript, prepareTranscript, type RedactionConfig } from "./redaction";
import { buildRiskSummary } from "./risk";

// Parse CLI arguments
const { values: args } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    port: { type: "string", short: "p", default: "8800" },
    claude: { type: "string", default: "~/.claude/projects" },
    codex: { type: "string", default: "~/.codex/sessions" },
    gemini: { type: "string", default: "~/.gemini/tmp" },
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

// Expand ~ to home directory
function expandHome(path: string): string {
  if (path.startsWith("~/")) {
    return join(process.env.HOME ?? "", path.slice(2));
  }
  return path;
}

// Create app
const app = new Hono();

// Enable CORS for development
app.use("*", cors());

// API Routes
app.get("/api/health", (c) => c.json({ ok: true, service: "review-standalone" }));

// List all transcripts
app.get("/api/transcripts", async (c) => {
  try {
    const expandedPaths: Record<string, string> = {};
    for (const [agent, path] of Object.entries(AGENT_PATHS)) {
      expandedPaths[agent] = expandHome(path);
    }

    const { transcripts, stats } = await scanAllTranscripts(expandedPaths);

    // Sort by modification time (newest first)
    transcripts.sort((a, b) => b.modifiedAt - a.modifiedAt);

    return c.json({
      ok: true,
      transcripts,
      stats,
      paths: AGENT_PATHS
    });
  } catch (error) {
    return c.json({
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }, 500);
  }
});

// Get transcript entries
app.get("/api/transcripts/:agent/:id", async (c) => {
  try {
    const agent = c.req.param("agent") as AgentType;
    const id = decodeURIComponent(c.req.param("id"));
    const offset = parseInt(c.req.query("offset") ?? "0", 10);
    const limit = parseInt(c.req.query("limit") ?? "500", 10);

    // Find transcript by scanning (could be optimized with caching)
    const basePath = expandHome(AGENT_PATHS[agent] ?? "");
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

// Get transcript by path (for direct file access)
app.post("/api/transcripts/by-path", async (c) => {
  try {
    const body = await c.req.json();
    const { path: filePath, offset = 0, limit = 500 } = body;

    if (!filePath) {
      return c.json({ ok: false, error: "Path required" }, 400);
    }

    const expandedPath = expandHome(filePath);
    const agent = detectAgentFromPath(expandedPath);

    if (!agent) {
      return c.json({ ok: false, error: "Could not detect agent type from path" }, 400);
    }

    const { entries, total } = await parseEntries(expandedPath, agent, { offset, limit });

    return c.json({
      ok: true,
      path: expandedPath,
      agent,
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

// Prepare transcript for review (with redaction preview)
app.post("/api/review/prepare", async (c) => {
  try {
    const body = await c.req.json();
    const {
      path: filePath,
      config = { redactSecrets: true, redactPii: true, redactPaths: true },
      stripFields = [],
      previewLines = 50,
      previewChars = 10000,
      rawPreviewLimit = 50000
    } = body;

    if (!filePath) {
      return c.json({ ok: false, error: "Path required" }, 400);
    }

    const expandedPath = expandHome(filePath);
    const result = await prepareTranscript(
      expandedPath,
      config as RedactionConfig,
      stripFields,
      previewLines,
      previewChars,
      rawPreviewLimit
    );

    return c.json({ ok: true, ...result });
  } catch (error) {
    return c.json({
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }, 500);
  }
});

// Redact transcript (full redaction)
app.post("/api/review/redact", async (c) => {
  try {
    const body = await c.req.json();
    const {
      path: filePath,
      config = { redactSecrets: true, redactPii: true, redactPaths: true },
      stripFields = []
    } = body;

    if (!filePath) {
      return c.json({ ok: false, error: "Path required" }, 400);
    }

    const expandedPath = expandHome(filePath);
    const { lines, report } = await redactTranscript(
      expandedPath,
      config as RedactionConfig,
      stripFields
    );

    return c.json({
      ok: true,
      redactedContent: lines.join("\n"),
      lineCount: lines.length,
      report
    });
  } catch (error) {
    return c.json({
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }, 500);
  }
});

// Analyze risk
app.post("/api/review/risk", async (c) => {
  try {
    const body = await c.req.json();
    const {
      path: filePath,
      thresholds = { secrets: 1, pii: 3, paths: 5 },
      maxPreviewLines = 100
    } = body;

    if (!filePath) {
      return c.json({ ok: false, error: "Path required" }, 400);
    }

    const expandedPath = expandHome(filePath);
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

    return c.json({ ok: true, summary });
  } catch (error) {
    return c.json({
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }, 500);
  }
});

// Serve static web UI
const webDir = join(import.meta.dir, "..", "web");
app.use("/*", serveStatic({ root: webDir }));

// Fallback to index.html for SPA routing
app.get("*", async (c) => {
  const indexPath = join(webDir, "index.html");
  try {
    const content = await readFile(indexPath, "utf-8");
    return c.html(content);
  } catch {
    return c.text("Not found", 404);
  }
});

// Start server
console.log(`
┌─────────────────────────────────────────────────────────┐
│                                                         │
│   Agentwatch Review Server                              │
│                                                         │
│   URL: http://localhost:${PORT}                           │
│                                                         │
│   Transcript Paths:                                     │
│   • Claude: ${AGENT_PATHS.claude.padEnd(40)}│
│   • Codex:  ${AGENT_PATHS.codex.padEnd(40)}│
│   • Gemini: ${AGENT_PATHS.gemini.padEnd(40)}│
│                                                         │
└─────────────────────────────────────────────────────────┘
`);

export default {
  port: PORT,
  fetch: app.fetch
};
