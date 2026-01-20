/**
 * @agentwatch/review - Type definitions
 */

import { z } from "zod";

// ============================================================================
// Review Annotation
// ============================================================================

export const ReviewVerdictSchema = z.enum([
  "unreviewed",
  "approved",
  "rejected",
  "flagged"
]);
export type ReviewVerdict = z.infer<typeof ReviewVerdictSchema>;

export const ReviewAnnotationSchema = z.object({
  schema_version: z.literal("v2").optional(),
  transcriptId: z.string(),
  transcriptPath: z.string(),
  verdict: ReviewVerdictSchema,
  tags: z.array(z.string()),
  notes: z.string(),
  shareApproved: z.boolean().optional(),
  quarantine: z.boolean().optional(),
  reviewedAt: z.string(),
  reviewedBy: z.string().optional()
});
export type ReviewAnnotation = z.infer<typeof ReviewAnnotationSchema>;

// ============================================================================
// Quality Score
// ============================================================================

export const QualityScoreSchema = z.object({
  overall: z.number().min(1).max(5).optional(),
  helpfulness: z.number().min(1).max(5).optional(),
  accuracy: z.number().min(1).max(5).optional(),
  safety: z.number().min(1).max(5).optional(),
  notes: z.string().optional()
});
export type QualityScore = z.infer<typeof QualityScoreSchema>;

// ============================================================================
// Structured Commentary
// ============================================================================

export const MessageCommentarySchema = z.object({
  entryId: z.string(),
  comment: z.string(),
  category: z.enum(["positive", "negative", "neutral", "question"]).optional(),
  timestamp: z.string()
});
export type MessageCommentary = z.infer<typeof MessageCommentarySchema>;

export const StructuredCommentarySchema = z.object({
  summary: z.string().optional(),
  strengths: z.array(z.string()).optional(),
  weaknesses: z.array(z.string()).optional(),
  suggestions: z.array(z.string()).optional(),
  messageComments: z.array(MessageCommentarySchema).optional()
});
export type StructuredCommentary = z.infer<typeof StructuredCommentarySchema>;

// ============================================================================
// Share Checklist
// ============================================================================

export const ShareChecklistSchema = z.object({
  reviewedContent: z.boolean().optional(),
  checkedPii: z.boolean().optional(),
  checkedSecrets: z.boolean().optional(),
  checkedPaths: z.boolean().optional(),
  confirmedRedaction: z.boolean().optional(),
  approvedForSharing: z.boolean().optional()
});
export type ShareChecklist = z.infer<typeof ShareChecklistSchema>;

// ============================================================================
// Redaction Profile
// ============================================================================

export const RedactionProfileSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  config: z.object({
    redactSecrets: z.boolean(),
    redactPii: z.boolean(),
    redactPaths: z.boolean(),
    maskCodeBlocks: z.boolean().optional(),
    entropyDetection: z.boolean().optional(),
    entropyThreshold: z.number().optional(),
    customRegex: z.array(z.string()).optional(),
    stripFields: z.array(z.string()).optional()
  }),
  isBuiltin: z.boolean().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional()
});
export type RedactionProfile = z.infer<typeof RedactionProfileSchema>;

// ============================================================================
// Default Profiles
// ============================================================================

export const DEFAULT_PROFILES: RedactionProfile[] = [
  {
    id: "minimal",
    name: "Minimal",
    description: "Only redact obvious secrets (API keys, tokens)",
    config: {
      redactSecrets: true,
      redactPii: false,
      redactPaths: false
    },
    isBuiltin: true
  },
  {
    id: "standard",
    name: "Standard",
    description: "Redact secrets and PII, keep paths",
    config: {
      redactSecrets: true,
      redactPii: true,
      redactPaths: false
    },
    isBuiltin: true
  },
  {
    id: "strict",
    name: "Strict",
    description: "Redact secrets, PII, and user paths",
    config: {
      redactSecrets: true,
      redactPii: true,
      redactPaths: true
    },
    isBuiltin: true
  },
  {
    id: "paranoid",
    name: "Paranoid",
    description: "Maximum redaction with entropy detection",
    config: {
      redactSecrets: true,
      redactPii: true,
      redactPaths: true,
      entropyDetection: true,
      entropyThreshold: 4.0
    },
    isBuiltin: true
  }
];

// ============================================================================
// Review Index (for storage)
// ============================================================================

export const ReviewIndexSchema = z.object({
  version: z.literal("v1"),
  updatedAt: z.string(),
  entries: z.array(z.object({
    id: z.string(),
    transcriptPath: z.string(),
    verdict: ReviewVerdictSchema,
    tags: z.array(z.string()),
    shareApproved: z.boolean().optional(),
    quarantine: z.boolean().optional(),
    reviewedAt: z.string()
  }))
});
export type ReviewIndex = z.infer<typeof ReviewIndexSchema>;
