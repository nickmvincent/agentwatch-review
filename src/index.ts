/**
 * @agentwatch/review - Standalone transcript review library
 *
 * Review, redact, and analyze agent transcripts for sharing.
 *
 * @example
 * ```typescript
 * import { redactTranscript, analyzeTranscriptRisk, DEFAULT_PROFILES } from "@agentwatch/review";
 *
 * // Redact a transcript
 * const { redacted, report } = await redactTranscript(entries, {
 *   redactSecrets: true,
 *   redactPii: true,
 *   redactPaths: true
 * });
 *
 * // Analyze risk
 * const risk = analyzeTranscriptRisk(entries);
 * console.log(risk.level, risk.summary);
 * ```
 */

// Types
export * from "./types.js";

// Redaction
export {
  redactTranscript,
  redactText,
  redactValue,
  prepareTranscript,
  calculateEntropy,
  detectHighEntropyStrings,
  parseCustomRegex,
  buildEnabledCategories,
  REDACTION_RULES,
  type RedactionConfig,
  type RedactionReport
} from "./redaction.js";

// Risk Analysis
export {
  analyzeTranscriptRisk,
  buildRiskSummary,
  buildRiskCounts,
  evaluateRisk,
  type RiskLevel,
  type RiskEvaluation,
  type RiskDetail,
  type RiskSummary
} from "./risk.js";
