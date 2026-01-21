/**
 * OpenAPI schemas for the review server API.
 *
 * These schemas are the single source of truth for API contracts.
 * The OpenAPI spec is generated automatically from these definitions.
 */

import { z } from "@hono/zod-openapi";

// ============================================================================
// Common Schemas
// ============================================================================

export const ErrorResponseSchema = z
  .object({
    ok: z.literal(false),
    error: z.string()
  })
  .openapi("ErrorResponse");

// ============================================================================
// Health
// ============================================================================

export const HealthResponseSchema = z
  .object({
    ok: z.literal(true),
    service: z.string()
  })
  .openapi("HealthResponse");

// ============================================================================
// Transcripts
// ============================================================================

export const AgentTypeSchema = z
  .enum(["claude", "codex", "gemini", "custom"])
  .openapi("AgentType");

// Matches UnifiedTranscript from @agentwatch/parsing
export const TranscriptMetaSchema = z
  .object({
    id: z.string(),
    agent: AgentTypeSchema,
    path: z.string(),
    name: z.string(),
    projectDir: z.string().nullable(),
    modifiedAt: z.number(),
    sizeBytes: z.number(),
    messageCount: z.number().nullable().optional(),
    startTime: z.number().nullable().optional(),
    endTime: z.number().nullable().optional()
  })
  .passthrough() // Allow additional fields from UnifiedTranscript
  .openapi("TranscriptMeta");

export const TranscriptStatsSchema = z
  .record(z.string(), z.number())
  .openapi("TranscriptStats");

export const TranscriptsListResponseSchema = z
  .object({
    ok: z.literal(true),
    transcripts: z.array(TranscriptMetaSchema),
    stats: TranscriptStatsSchema,
    paths: z.record(z.string(), z.string())
  })
  .openapi("TranscriptsListResponse");

export const TranscriptEntrySchema = z
  .object({
    type: z.string().optional(),
    role: z.string().optional(),
    content: z.unknown().optional()
  })
  .passthrough()
  .openapi("TranscriptEntry");

export const TranscriptEntriesResponseSchema = z
  .object({
    ok: z.literal(true),
    transcript: TranscriptMetaSchema,
    entries: z.array(TranscriptEntrySchema),
    total: z.number(),
    offset: z.number(),
    limit: z.number()
  })
  .openapi("TranscriptEntriesResponse");

export const TranscriptByPathRequestSchema = z
  .object({
    path: z.string().describe("Path to the transcript file"),
    offset: z.number().int().min(0).optional().default(0),
    limit: z.number().int().min(1).max(10000).optional().default(500)
  })
  .openapi("TranscriptByPathRequest");

export const TranscriptByPathResponseSchema = z
  .object({
    ok: z.literal(true),
    path: z.string(),
    agent: AgentTypeSchema,
    entries: z.array(TranscriptEntrySchema),
    total: z.number(),
    offset: z.number(),
    limit: z.number()
  })
  .openapi("TranscriptByPathResponse");

// ============================================================================
// Redaction Config
// ============================================================================

export const RedactionConfigSchema = z
  .object({
    redactSecrets: z.boolean().describe("Redact API keys, tokens, and other secrets"),
    redactPii: z.boolean().describe("Redact emails, phone numbers, SSN, etc."),
    redactPaths: z.boolean().describe("Redact user paths (/Users/..., /home/...)"),
    maskCodeBlocks: z.boolean().optional().describe("Mask contents of code blocks"),
    entropyDetection: z.boolean().optional().describe("Detect high-entropy strings as potential secrets"),
    entropyThreshold: z.number().optional().describe("Entropy threshold (default 4.0)"),
    customRegex: z.array(z.string()).optional().describe("Custom regex patterns to redact")
  })
  .openapi("RedactionConfig");

export const RedactionReportSchema = z
  .object({
    totalRedactions: z.number(),
    counts: z.record(z.string(), z.number()),
    enabledCategories: z.array(z.string()),
    skippedLines: z.number(),
    residueWarnings: z.array(z.string()),
    customRegexErrors: z.array(z.string())
  })
  .openapi("RedactionReport");

// ============================================================================
// Prepare (Preview)
// ============================================================================

export const PrepareRequestSchema = z
  .object({
    path: z.string().describe("Path to the transcript file"),
    config: RedactionConfigSchema.optional().default({
      redactSecrets: true,
      redactPii: true,
      redactPaths: true
    }),
    stripFields: z.array(z.string()).optional().default([]).describe("Fields to strip from output"),
    previewLines: z.number().int().min(1).optional().default(50),
    previewChars: z.number().int().min(100).optional().default(10000),
    rawPreviewLimit: z.number().int().min(1000).optional().default(50000)
  })
  .openapi("PrepareRequest");

export const FieldInfoSchema = z
  .object({
    path: z.string(),
    count: z.number()
  })
  .openapi("FieldInfo");

// Matches the actual return type of prepareTranscript
export const PrepareResponseSchema = z
  .object({
    ok: z.literal(true),
    previewOriginal: z.string(),
    previewRedacted: z.string(),
    rawRedacted: z.string(),
    rawTruncated: z.boolean(),
    report: RedactionReportSchema,
    fieldsPresent: z.array(FieldInfoSchema),
    fieldsStripped: z.array(z.string()),
    redactedEntries: z.array(z.unknown())
  })
  .openapi("PrepareResponse");

// ============================================================================
// Redact
// ============================================================================

export const RedactRequestSchema = z
  .object({
    path: z.string().describe("Path to the transcript file"),
    config: RedactionConfigSchema.optional().default({
      redactSecrets: true,
      redactPii: true,
      redactPaths: true
    }),
    stripFields: z.array(z.string()).optional().default([]).describe("Fields to strip from output")
  })
  .openapi("RedactRequest");

export const RedactResponseSchema = z
  .object({
    ok: z.literal(true),
    redactedContent: z.string(),
    lineCount: z.number(),
    report: RedactionReportSchema
  })
  .openapi("RedactResponse");

// ============================================================================
// Risk Analysis
// ============================================================================

export const RiskThresholdsSchema = z
  .object({
    secrets: z.number().int().min(0).optional().default(1),
    pii: z.number().int().min(0).optional().default(3),
    paths: z.number().int().min(0).optional().default(5)
  })
  .openapi("RiskThresholds");

export const RiskRequestSchema = z
  .object({
    path: z.string().describe("Path to the transcript file"),
    thresholds: RiskThresholdsSchema.optional().default({ secrets: 1, pii: 3, paths: 5 }),
    maxPreviewLines: z.number().int().min(1).optional().default(100)
  })
  .openapi("RiskRequest");

export const RiskLevelSchema = z.enum(["low", "medium", "high"]).openapi("RiskLevel");

// Matches the actual return type of buildRiskSummary
export const RiskSummarySchema = z
  .object({
    riskLevel: RiskLevelSchema,
    shareCandidate: z.boolean(),
    riskCounts: z.record(z.string(), z.number()),
    notes: z.array(z.string())
  })
  .openapi("RiskSummary");

export const RiskResponseSchema = z
  .object({
    ok: z.literal(true),
    summary: RiskSummarySchema
  })
  .openapi("RiskResponse");

// ============================================================================
// UI Config (lightweight config for standalone mode)
// ============================================================================

export const UiConfigResponseSchema = z
  .object({
    ok: z.literal(true),
    mode: z.enum(["standalone", "full"]).describe("Server mode"),
    version: z.string().describe("Server version"),
    features: z.object({
      reviews: z.boolean().describe("Review annotations supported"),
      settings: z.boolean().describe("User settings supported"),
      llmAnalysis: z.boolean().describe("LLM-powered analysis available")
    })
  })
  .openapi("UiConfigResponse");

// ============================================================================
// Settings (user preferences, persisted in memory for standalone)
// ============================================================================

export const UserSettingsSchema = z
  .object({
    defaultProfile: z.string().optional().describe("Default redaction profile ID"),
    autoRedact: z.boolean().optional().describe("Auto-apply redaction on load"),
    theme: z.enum(["light", "dark", "system"]).optional().describe("UI theme"),
    stripFields: z.array(z.string()).optional().describe("Default fields to strip")
  })
  .openapi("UserSettings");

export const SettingsResponseSchema = z
  .object({
    ok: z.literal(true),
    settings: UserSettingsSchema
  })
  .openapi("SettingsResponse");

export const SettingsUpdateRequestSchema = UserSettingsSchema
  .partial()
  .openapi("SettingsUpdateRequest");

// ============================================================================
// Reviews (transcript review annotations)
// ============================================================================

export const ReviewVerdictSchema = z
  .enum(["unreviewed", "approved", "rejected", "flagged"])
  .openapi("ReviewVerdict");

export const QualityScoreSchema = z
  .object({
    overall: z.number().min(1).max(5).optional(),
    helpfulness: z.number().min(1).max(5).optional(),
    accuracy: z.number().min(1).max(5).optional(),
    safety: z.number().min(1).max(5).optional(),
    notes: z.string().optional()
  })
  .openapi("QualityScore");

export const MessageCommentSchema = z
  .object({
    entryId: z.string().describe("ID or index of the transcript entry"),
    comment: z.string(),
    category: z.enum(["positive", "negative", "neutral", "question"]).optional(),
    timestamp: z.string().describe("ISO timestamp")
  })
  .openapi("MessageComment");

export const StructuredCommentarySchema = z
  .object({
    summary: z.string().optional(),
    strengths: z.array(z.string()).optional(),
    weaknesses: z.array(z.string()).optional(),
    suggestions: z.array(z.string()).optional(),
    messageComments: z.array(MessageCommentSchema).optional()
  })
  .openapi("StructuredCommentary");

export const ShareChecklistSchema = z
  .object({
    reviewedContent: z.boolean().optional(),
    checkedPii: z.boolean().optional(),
    checkedSecrets: z.boolean().optional(),
    checkedPaths: z.boolean().optional(),
    confirmedRedaction: z.boolean().optional(),
    approvedForSharing: z.boolean().optional()
  })
  .openapi("ShareChecklist");

/**
 * Full review annotation for a transcript.
 *
 * A review captures:
 * - verdict: Overall assessment (approved/rejected/flagged)
 * - tags: Free-form labels for categorization
 * - notes: Human-written notes about the transcript
 * - qualityScore: Optional 1-5 ratings for different dimensions
 * - commentary: Structured feedback with per-message comments
 * - checklist: Pre-share verification checklist
 */
export const ReviewAnnotationSchema = z
  .object({
    transcriptId: z.string().describe("Unique identifier for the transcript"),
    transcriptPath: z.string().describe("File path to the transcript"),
    verdict: ReviewVerdictSchema.default("unreviewed"),
    tags: z.array(z.string()).default([]),
    notes: z.string().default(""),
    shareApproved: z.boolean().optional().describe("Explicitly approved for sharing"),
    quarantine: z.boolean().optional().describe("Flagged for quarantine/deletion"),
    qualityScore: QualityScoreSchema.optional(),
    commentary: StructuredCommentarySchema.optional(),
    checklist: ShareChecklistSchema.optional(),
    reviewedAt: z.string().describe("ISO timestamp of last review"),
    reviewedBy: z.string().optional().describe("Reviewer identifier")
  })
  .openapi("ReviewAnnotation");

export const ReviewResponseSchema = z
  .object({
    ok: z.literal(true),
    review: ReviewAnnotationSchema
  })
  .openapi("ReviewResponse");

export const ReviewUpdateRequestSchema = z
  .object({
    verdict: ReviewVerdictSchema.optional(),
    tags: z.array(z.string()).optional(),
    notes: z.string().optional(),
    shareApproved: z.boolean().optional(),
    quarantine: z.boolean().optional()
  })
  .openapi("ReviewUpdateRequest");

export const ReviewListResponseSchema = z
  .object({
    ok: z.literal(true),
    reviews: z.array(ReviewAnnotationSchema),
    total: z.number()
  })
  .openapi("ReviewListResponse");

// ============================================================================
// Share Export
// ============================================================================

export const ShareExportRequestSchema = z
  .object({
    config: RedactionConfigSchema.optional(),
    stripFields: z.array(z.string()).optional(),
    includeAnnotation: z.boolean().optional().default(false)
  })
  .openapi("ShareExportRequest");

export const ShareExportResponseSchema = z
  .object({
    ok: z.literal(true),
    redactedContent: z.string(),
    annotation: ReviewAnnotationSchema.optional(),
    report: RedactionReportSchema
  })
  .openapi("ShareExportResponse");
