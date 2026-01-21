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
  type AgentType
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
  RiskResponseSchema,
  UiConfigResponseSchema,
  UserSettingsSchema,
  SettingsResponseSchema,
  SettingsUpdateRequestSchema,
  ReviewAnnotationSchema,
  ReviewResponseSchema,
  ReviewUpdateRequestSchema,
  ReviewListResponseSchema,
  QualityScoreSchema,
  StructuredCommentarySchema,
  MessageCommentSchema,
  ShareChecklistSchema,
  ShareExportRequestSchema,
  ShareExportResponseSchema
} from "./api-schemas.js";
import { z } from "@hono/zod-openapi";

type AgentPathsConfig = {
  claude: string;
  codex: string;
  gemini: string;
};

export type ReviewAppOptions = {
  port?: number;
  agentPaths?: Partial<AgentPathsConfig>;
  allowAnyPath?: boolean;
  corsAny?: boolean;
  corsOrigins?: string[];
};

type ResolvedReviewAppOptions = {
  port: number;
  agentPaths: AgentPathsConfig;
  allowAnyPath: boolean;
  corsAny: boolean;
  corsOrigins: string[];
};

const DEFAULT_AGENT_PATHS: AgentPathsConfig = {
  claude: "~/.claude/projects",
  codex: "~/.codex/sessions",
  gemini: "~/.gemini/tmp"
};

// ============================================================================
// In-Memory Storage for Settings and Reviews
// ============================================================================

type UserSettings = z.infer<typeof UserSettingsSchema>;
type ReviewAnnotation = z.infer<typeof ReviewAnnotationSchema>;
type QualityScore = z.infer<typeof QualityScoreSchema>;
type StructuredCommentary = z.infer<typeof StructuredCommentarySchema>;
type ShareChecklist = z.infer<typeof ShareChecklistSchema>;

/**
 * In-memory storage for the standalone server.
 * Data persists only for the lifetime of the server process.
 *
 * For persistent storage, consider:
 * - Writing to ~/.agentwatch/reviews.json
 * - Using SQLite via bun:sqlite
 */
class StandaloneStorage {
  private settings: UserSettings = {
    defaultProfile: "standard",
    autoRedact: false,
    theme: "system",
    stripFields: []
  };

  private reviews: Map<string, ReviewAnnotation> = new Map();

  getSettings(): UserSettings {
    return { ...this.settings };
  }

  updateSettings(update: Partial<UserSettings>): UserSettings {
    this.settings = { ...this.settings, ...update };
    return { ...this.settings };
  }

  getReview(transcriptId: string): ReviewAnnotation | undefined {
    return this.reviews.get(transcriptId);
  }

  getOrCreateReview(transcriptId: string, transcriptPath: string): ReviewAnnotation {
    let review = this.reviews.get(transcriptId);
    if (!review) {
      review = {
        transcriptId,
        transcriptPath,
        verdict: "unreviewed",
        tags: [],
        notes: "",
        reviewedAt: new Date().toISOString()
      };
      this.reviews.set(transcriptId, review);
    }
    return review;
  }

  updateReview(transcriptId: string, update: Partial<ReviewAnnotation>): ReviewAnnotation | undefined {
    const review = this.reviews.get(transcriptId);
    if (!review) return undefined;
    const updated = { ...review, ...update, reviewedAt: new Date().toISOString() };
    this.reviews.set(transcriptId, updated);
    return updated;
  }

  setQualityScore(transcriptId: string, score: QualityScore): ReviewAnnotation | undefined {
    const review = this.reviews.get(transcriptId);
    if (!review) return undefined;
    review.qualityScore = score;
    review.reviewedAt = new Date().toISOString();
    return review;
  }

  setCommentary(transcriptId: string, commentary: StructuredCommentary): ReviewAnnotation | undefined {
    const review = this.reviews.get(transcriptId);
    if (!review) return undefined;
    review.commentary = commentary;
    review.reviewedAt = new Date().toISOString();
    return review;
  }

  addMessageComment(
    transcriptId: string,
    comment: { entryId: string; comment: string; category?: "positive" | "negative" | "neutral" | "question" }
  ): ReviewAnnotation | undefined {
    const review = this.reviews.get(transcriptId);
    if (!review) return undefined;
    if (!review.commentary) {
      review.commentary = { messageComments: [] };
    }
    if (!review.commentary.messageComments) {
      review.commentary.messageComments = [];
    }
    review.commentary.messageComments.push({
      ...comment,
      timestamp: new Date().toISOString()
    });
    review.reviewedAt = new Date().toISOString();
    return review;
  }

  setChecklist(transcriptId: string, checklist: ShareChecklist): ReviewAnnotation | undefined {
    const review = this.reviews.get(transcriptId);
    if (!review) return undefined;
    review.checklist = checklist;
    review.reviewedAt = new Date().toISOString();
    return review;
  }

  listReviews(): ReviewAnnotation[] {
    return Array.from(this.reviews.values());
  }

  deleteReview(transcriptId: string): boolean {
    return this.reviews.delete(transcriptId);
  }
}

// Global storage instance (per-process)
const storage = new StandaloneStorage();

function resolveOptions(options: ReviewAppOptions = {}): ResolvedReviewAppOptions {
  const port =
    typeof options.port === "number" && Number.isFinite(options.port)
      ? Math.trunc(options.port)
      : 8800;

  const agentPaths: AgentPathsConfig = {
    claude: options.agentPaths?.claude ?? DEFAULT_AGENT_PATHS.claude,
    codex: options.agentPaths?.codex ?? DEFAULT_AGENT_PATHS.codex,
    gemini: options.agentPaths?.gemini ?? DEFAULT_AGENT_PATHS.gemini
  };

  const corsOrigins = (options.corsOrigins ?? [])
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    port: port > 0 ? port : 8800,
    agentPaths,
    allowAnyPath: Boolean(options.allowAnyPath),
    corsAny: Boolean(options.corsAny),
    corsOrigins
  };
}

function parseCliOptions(): ReviewAppOptions {
  const { values: args } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      port: { type: "string", short: "p", default: "8800" },
      claude: { type: "string", default: DEFAULT_AGENT_PATHS.claude },
      codex: { type: "string", default: DEFAULT_AGENT_PATHS.codex },
      gemini: { type: "string", default: DEFAULT_AGENT_PATHS.gemini },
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

  const port = parseInt(args.port ?? "8800", 10);
  return {
    port: Number.isFinite(port) ? port : 8800,
    agentPaths: {
      claude: args.claude ?? DEFAULT_AGENT_PATHS.claude,
      codex: args.codex ?? DEFAULT_AGENT_PATHS.codex,
      gemini: args.gemini ?? DEFAULT_AGENT_PATHS.gemini
    },
    allowAnyPath: Boolean(args["allow-any-path"]),
    corsAny: Boolean(args["cors-any"]),
    corsOrigins: typeof args.cors === "string" ? args.cors.split(",") : []
  };
}

// Expand ~ to home directory
function expandHome(path: string): string {
  if (path.startsWith("~/")) {
    return join(process.env.HOME ?? "", path.slice(2));
  }
  return path;
}

export function createReviewApp(options: ReviewAppOptions = {}) {
  const resolved = resolveOptions(options);
  const { port, agentPaths, allowAnyPath, corsAny, corsOrigins } = resolved;

  const agentRoots: Record<string, string> = Object.fromEntries(
    Object.entries(agentPaths).map(([agent, path]) => [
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
    const resolvedPath = resolve(expanded);
    if (allowAnyPath) return resolvedPath;

    // Resolve symlinks to prevent path traversal attacks
    // Reject if realpath fails (file doesn't exist or permission denied)
    let targetPath: string;
    try {
      targetPath = await realpath(resolvedPath);
    } catch {
      throw new Error("path_not_allowed");
    }

    const roots = Object.values(agentRoots).filter(Boolean);
    for (const root of roots) {
      // For roots, fall back to the original path if realpath fails
      // (root dir may not exist yet, which is fine)
      const rootPath = await realpath(root).catch(() => root);
      if (isPathWithin(rootPath, targetPath)) {
        return resolvedPath;
      }
    }

    throw new Error("path_not_allowed");
  }

  // Create app with OpenAPI support
  const app = new OpenAPIHono();

  // Enable CORS only when explicitly configured
  if (corsAny) {
    app.use("*", cors());
  } else if (corsOrigins.length > 0) {
    const allowed = new Set(corsOrigins);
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
    description:
      "Scans configured directories and returns all discovered transcripts sorted by modification time",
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
      const { transcripts, stats } = await scanAllTranscripts(agentRoots);
      transcripts.sort((a, b) => b.modifiedAt - a.modifiedAt);

      return c.json(
        {
          ok: true as const,
          transcripts,
          stats,
          paths: agentPaths
        },
        200
      );
    } catch (error) {
      return c.json(
        {
          ok: false as const,
          error: error instanceof Error ? error.message : String(error)
        },
        500
      );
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

      const basePath = agentRoots[agent];
      if (!basePath) {
        return c.json({ ok: false, error: "Unknown agent type" }, 400);
      }
      const transcripts = await scanTranscripts(basePath, agent);
      const transcript = transcripts.find(
        (t) => t.id === `${agent}:${id}` || t.name === id
      );

      if (!transcript) {
        return c.json({ ok: false, error: "Transcript not found" }, 404);
      }

      // parseEntries expects a supported agent type, not "custom"
      const parseAgent = agent === "custom" ? "claude" : agent;
      const { entries, total } = await parseEntries(transcript.path, parseAgent, {
        offset,
        limit
      });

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
        return c.json(
          { ok: false as const, error: "Could not detect agent type from path" },
          400
        );
      }

      const { entries, total } = await parseEntries(expandedPath, agent, {
        offset,
        limit
      });

      return c.json(
        {
          ok: true as const,
          path: expandedPath,
          agent,
          entries,
          total,
          offset,
          limit
        },
        200
      );
    } catch (error) {
      return c.json(
        {
          ok: false as const,
          error: error instanceof Error ? error.message : String(error)
        },
        500
      );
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
      return c.json(
        {
          ok: false as const,
          error: error instanceof Error ? error.message : String(error)
        },
        500
      );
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

      return c.json(
        {
          ok: true as const,
          redactedContent: lines.join("\n"),
          lineCount: lines.length,
          report
        },
        200
      );
    } catch (error) {
      return c.json(
        {
          ok: false as const,
          error: error instanceof Error ? error.message : String(error)
        },
        500
      );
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
      return c.json(
        {
          ok: false as const,
          error: error instanceof Error ? error.message : String(error)
        },
        500
      );
    }
  });

  // ============================================================================
  // UI Config, Settings, and Reviews
  // ============================================================================

  // UI Config - returns server capabilities for the web UI
  const uiConfigRoute = createRoute({
    method: "get",
    path: "/api/ui-config",
    tags: ["Config"],
    summary: "Get UI configuration",
    description: "Returns server mode and available features for the web UI",
    responses: {
      200: {
        description: "UI configuration",
        content: { "application/json": { schema: UiConfigResponseSchema } }
      }
    }
  });

  app.openapi(uiConfigRoute, (c) => {
    return c.json({
      ok: true as const,
      mode: "standalone" as const,
      version: "0.1.0",
      features: {
        reviews: true,
        settings: true,
        llmAnalysis: false // Not implemented in standalone
      }
    }, 200);
  });

  // Settings - GET
  const settingsGetRoute = createRoute({
    method: "get",
    path: "/api/settings",
    tags: ["Settings"],
    summary: "Get user settings",
    responses: {
      200: {
        description: "User settings",
        content: { "application/json": { schema: SettingsResponseSchema } }
      }
    }
  });

  app.openapi(settingsGetRoute, (c) => {
    return c.json({ ok: true as const, settings: storage.getSettings() }, 200);
  });

  // Settings - PUT
  const settingsUpdateRoute = createRoute({
    method: "put",
    path: "/api/settings",
    tags: ["Settings"],
    summary: "Update user settings",
    request: {
      body: { content: { "application/json": { schema: SettingsUpdateRequestSchema } } }
    },
    responses: {
      200: {
        description: "Updated settings",
        content: { "application/json": { schema: SettingsResponseSchema } }
      }
    }
  });

  app.openapi(settingsUpdateRoute, (c) => {
    const body = c.req.valid("json");
    const settings = storage.updateSettings(body);
    return c.json({ ok: true as const, settings }, 200);
  });

  // Reviews - GET (single review by transcript ID)
  const reviewGetRoute = createRoute({
    method: "get",
    path: "/api/reviews/{id}",
    tags: ["Reviews"],
    summary: "Get review for a transcript",
    description: "Returns the review annotation for a transcript, creating a new one if it doesn't exist",
    request: {
      params: z.object({ id: z.string().describe("Transcript ID (URL-encoded)") })
    },
    responses: {
      200: {
        description: "Review annotation",
        content: { "application/json": { schema: ReviewResponseSchema } }
      }
    }
  });

  app.openapi(reviewGetRoute, (c) => {
    const id = decodeURIComponent(c.req.param("id"));
    // Use ID as path placeholder if we don't have the actual path
    const review = storage.getOrCreateReview(id, id);
    return c.json({ ok: true as const, review }, 200);
  });

  // Reviews - PUT (update review)
  const reviewUpdateRoute = createRoute({
    method: "put",
    path: "/api/reviews/{id}",
    tags: ["Reviews"],
    summary: "Update review for a transcript",
    request: {
      params: z.object({ id: z.string() }),
      body: { content: { "application/json": { schema: ReviewUpdateRequestSchema } } }
    },
    responses: {
      200: {
        description: "Updated review",
        content: { "application/json": { schema: ReviewResponseSchema } }
      },
      404: {
        description: "Review not found",
        content: { "application/json": { schema: ErrorResponseSchema } }
      }
    }
  });

  app.openapi(reviewUpdateRoute, (c) => {
    const id = decodeURIComponent(c.req.param("id"));
    const body = c.req.valid("json");

    // Ensure review exists
    storage.getOrCreateReview(id, id);
    const review = storage.updateReview(id, body);

    if (!review) {
      return c.json({ ok: false as const, error: "Review not found" }, 404);
    }
    return c.json({ ok: true as const, review }, 200);
  });

  // Reviews - List all
  const reviewListRoute = createRoute({
    method: "get",
    path: "/api/reviews",
    tags: ["Reviews"],
    summary: "List all reviews",
    responses: {
      200: {
        description: "List of reviews",
        content: { "application/json": { schema: ReviewListResponseSchema } }
      }
    }
  });

  app.openapi(reviewListRoute, (c) => {
    const reviews = storage.listReviews();
    return c.json({ ok: true as const, reviews, total: reviews.length }, 200);
  });

  // Quality Score - PUT
  const qualityRoute = createRoute({
    method: "put",
    path: "/api/reviews/{id}/quality",
    tags: ["Reviews"],
    summary: "Set quality score for a review",
    request: {
      params: z.object({ id: z.string() }),
      body: { content: { "application/json": { schema: QualityScoreSchema } } }
    },
    responses: {
      200: {
        description: "Updated review",
        content: { "application/json": { schema: ReviewResponseSchema } }
      },
      404: {
        description: "Review not found",
        content: { "application/json": { schema: ErrorResponseSchema } }
      }
    }
  });

  app.openapi(qualityRoute, (c) => {
    const id = decodeURIComponent(c.req.param("id"));
    const body = c.req.valid("json");

    storage.getOrCreateReview(id, id);
    const review = storage.setQualityScore(id, body);

    if (!review) {
      return c.json({ ok: false as const, error: "Review not found" }, 404);
    }
    return c.json({ ok: true as const, review }, 200);
  });

  // Commentary - PUT
  const commentaryRoute = createRoute({
    method: "put",
    path: "/api/reviews/{id}/commentary",
    tags: ["Reviews"],
    summary: "Set structured commentary for a review",
    request: {
      params: z.object({ id: z.string() }),
      body: { content: { "application/json": { schema: StructuredCommentarySchema } } }
    },
    responses: {
      200: {
        description: "Updated review",
        content: { "application/json": { schema: ReviewResponseSchema } }
      },
      404: {
        description: "Review not found",
        content: { "application/json": { schema: ErrorResponseSchema } }
      }
    }
  });

  app.openapi(commentaryRoute, (c) => {
    const id = decodeURIComponent(c.req.param("id"));
    const body = c.req.valid("json");

    storage.getOrCreateReview(id, id);
    const review = storage.setCommentary(id, body);

    if (!review) {
      return c.json({ ok: false as const, error: "Review not found" }, 404);
    }
    return c.json({ ok: true as const, review }, 200);
  });

  // Message Comment - POST (add a single message comment)
  const messageCommentRoute = createRoute({
    method: "post",
    path: "/api/reviews/{id}/commentary/message",
    tags: ["Reviews"],
    summary: "Add a comment on a specific message",
    request: {
      params: z.object({ id: z.string() }),
      body: {
        content: {
          "application/json": {
            schema: z.object({
              entryId: z.string(),
              comment: z.string(),
              category: z.enum(["positive", "negative", "neutral", "question"]).optional()
            })
          }
        }
      }
    },
    responses: {
      200: {
        description: "Updated review",
        content: { "application/json": { schema: ReviewResponseSchema } }
      },
      404: {
        description: "Review not found",
        content: { "application/json": { schema: ErrorResponseSchema } }
      }
    }
  });

  app.openapi(messageCommentRoute, (c) => {
    const id = decodeURIComponent(c.req.param("id"));
    const body = c.req.valid("json");

    storage.getOrCreateReview(id, id);
    const review = storage.addMessageComment(id, body);

    if (!review) {
      return c.json({ ok: false as const, error: "Review not found" }, 404);
    }
    return c.json({ ok: true as const, review }, 200);
  });

  // Checklist - PUT
  const checklistRoute = createRoute({
    method: "put",
    path: "/api/reviews/{id}/checklist",
    tags: ["Reviews"],
    summary: "Update share checklist for a review",
    request: {
      params: z.object({ id: z.string() }),
      body: { content: { "application/json": { schema: ShareChecklistSchema } } }
    },
    responses: {
      200: {
        description: "Updated review",
        content: { "application/json": { schema: ReviewResponseSchema } }
      },
      404: {
        description: "Review not found",
        content: { "application/json": { schema: ErrorResponseSchema } }
      }
    }
  });

  app.openapi(checklistRoute, (c) => {
    const id = decodeURIComponent(c.req.param("id"));
    const body = c.req.valid("json");

    storage.getOrCreateReview(id, id);
    const review = storage.setChecklist(id, body);

    if (!review) {
      return c.json({ ok: false as const, error: "Review not found" }, 404);
    }
    return c.json({ ok: true as const, review }, 200);
  });

  // Analyze - POST (stub for LLM analysis, not implemented in standalone)
  const analyzeRoute = createRoute({
    method: "post",
    path: "/api/reviews/{id}/analyze",
    tags: ["Reviews"],
    summary: "Trigger LLM analysis of transcript",
    description: "Not implemented in standalone mode. Returns a placeholder response.",
    request: {
      params: z.object({ id: z.string() })
    },
    responses: {
      200: {
        description: "Analysis result (stub)",
        content: {
          "application/json": {
            schema: z.object({
              ok: z.literal(true),
              message: z.string(),
              implemented: z.literal(false)
            })
          }
        }
      }
    }
  });

  app.openapi(analyzeRoute, (c) => {
    return c.json({
      ok: true as const,
      message: "LLM analysis not available in standalone mode",
      implemented: false as const
    }, 200);
  });

  // Share/Export - POST
  const shareRoute = createRoute({
    method: "post",
    path: "/api/reviews/{id}/share",
    tags: ["Reviews"],
    summary: "Export redacted transcript for sharing",
    request: {
      params: z.object({ id: z.string() }),
      body: { content: { "application/json": { schema: ShareExportRequestSchema } } }
    },
    responses: {
      200: {
        description: "Redacted transcript ready for sharing",
        content: { "application/json": { schema: ShareExportResponseSchema } }
      },
      403: {
        description: "Path not accessible",
        content: { "application/json": { schema: ErrorResponseSchema } }
      },
      404: {
        description: "Review not found",
        content: { "application/json": { schema: ErrorResponseSchema } }
      },
      500: {
        description: "Export failed",
        content: { "application/json": { schema: ErrorResponseSchema } }
      }
    }
  });

  app.openapi(shareRoute, async (c) => {
    const id = decodeURIComponent(c.req.param("id"));
    const body = c.req.valid("json");

    const review = storage.getReview(id);
    if (!review) {
      return c.json({ ok: false as const, error: "Review not found. Load the transcript first." }, 404);
    }

    try {
      const config: RedactionConfig = body.config ?? {
        redactSecrets: true,
        redactPii: true,
        redactPaths: true
      };

      let expandedPath: string;
      try {
        expandedPath = await resolveAllowedPath(review.transcriptPath);
      } catch {
        return c.json(
          { ok: false as const, error: "Transcript path not accessible" },
          403
        );
      }

      const { lines, report } = await redactTranscript(
        expandedPath,
        config,
        body.stripFields ?? []
      );

      return c.json({
        ok: true as const,
        redactedContent: lines.join("\n"),
        annotation: body.includeAnnotation ? review : undefined,
        report
      }, 200);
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
    servers: [{ url: `http://localhost:${port}`, description: "Local development server" }]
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

  return { app, fetch: app.fetch, port, agentRoots, agentPaths };
}

const cliOptions = import.meta.main ? parseCliOptions() : {};
const { fetch, port, agentRoots } = createReviewApp(cliOptions);

if (import.meta.main) {
  console.log(`
┌─────────────────────────────────────────────────────────┐
│                                                         │
│   Agentwatch Review Server                              │
│                                                         │
│   URL: http://localhost:${port}                           │
│   OpenAPI: http://localhost:${port}/openapi.json          │
│                                                         │
│   Transcript Paths:                                     │
│   • Claude: ${agentRoots.claude.padEnd(40)}│
│   • Codex:  ${agentRoots.codex.padEnd(40)}│
│   • Gemini: ${agentRoots.gemini.padEnd(40)}│
│                                                         │
└─────────────────────────────────────────────────────────┘
`);
}

export default {
  port,
  fetch,
  idleTimeout: 60 // Allow up to 60 seconds for slow filesystem scans
};
