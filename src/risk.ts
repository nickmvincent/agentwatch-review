/**
 * Risk analysis logic for transcript triage.
 * Extracted from the triage service for consolidation into review.
 */

import { readFile } from "fs/promises";
import { REDACTION_RULES } from "./redaction";

export type RiskLevel = "low" | "medium" | "high";

export type RiskCounts = Record<string, number>;

export type RiskEvaluation = {
  level: RiskLevel;
  notes: string[];
  shareCandidate: boolean;
};

export type RiskSummary = {
  riskLevel: RiskLevel;
  shareCandidate: boolean;
  riskCounts: RiskCounts;
  notes: string[];
};

export type RiskDetail = {
  id: string;
  lineCount: number;
  parsedLines: number;
  parseErrors: number;
  typeCounts: Record<string, number>;
  roleCounts: Record<string, number>;
  approxTokens: number;
  riskCounts: RiskCounts;
  riskLevel: RiskLevel;
  shareCandidate: boolean;
  notes: string[];
};

export type TranscriptMeta = {
  id: string;
  agent: string;
  path: string;
  name: string;
  projectDir: string | null;
  modifiedAt: number;
  sizeBytes: number;
  messageCount: number | null;
  startTime: number | null;
  endTime: number | null;
};

export type RiskRecord = {
  transcript: TranscriptMeta;
  summary: RiskSummary;
};

// Use the same rules as REDACTION_RULES for consistent risk detection
const RISK_RULES = REDACTION_RULES.map((rule) => ({
  id: rule.id,
  category: rule.category,
  regex: rule.regex
}));

function countMatches(regex: RegExp, text: string): number {
  const matches = text.match(regex);
  return matches ? matches.length : 0;
}

export function buildRiskCounts(text: string): RiskCounts {
  const counts: RiskCounts = {};
  RISK_RULES.forEach((rule) => {
    const hits = countMatches(rule.regex, text);
    if (hits > 0) {
      counts[rule.category] = (counts[rule.category] ?? 0) + hits;
    }
  });
  return counts;
}

export function evaluateRisk(
  counts: RiskCounts,
  thresholds: { secrets: number; pii: number; paths: number }
): RiskEvaluation {
  const notes: string[] = [];
  let level: RiskLevel = "low";

  const secrets = counts.secrets ?? 0;
  const pii = counts.pii ?? 0;
  const paths = counts.paths ?? 0;

  if (secrets >= thresholds.secrets) {
    level = "high";
    notes.push("Secrets detected");
  }
  if (pii >= thresholds.pii) {
    level = level === "high" ? "high" : "medium";
    notes.push("PII detected");
  }
  if (paths >= thresholds.paths) {
    if (level === "low") level = "medium";
    notes.push("Path identifiers detected");
  }

  const shareCandidate = level === "low";
  if (shareCandidate) {
    notes.push("No risk flags triggered");
  }

  return { level, notes, shareCandidate };
}

export async function analyzeTranscriptRisk(
  transcript: TranscriptMeta,
  thresholds: { secrets: number; pii: number; paths: number },
  previewLimit: number
): Promise<{ detail: RiskDetail; previewLines: string[] }> {
  const raw = await readFile(transcript.path, "utf8");
  const lines = raw.split("\n").filter((line) => line.trim());
  const previewLines = lines.slice(0, previewLimit);
  const parsedLines: number[] = [];
  const typeCounts: Record<string, number> = {};
  const roleCounts: Record<string, number> = {};
  let parseErrors = 0;
  let textLength = 0;

  for (const line of lines) {
    try {
      const obj = JSON.parse(line);
      parsedLines.push(1);
      if (obj && typeof obj === "object") {
        const type = typeof obj.type === "string" ? obj.type : null;
        if (type) typeCounts[type] = (typeCounts[type] ?? 0) + 1;
        const role = typeof obj.role === "string" ? obj.role : null;
        if (role) roleCounts[role] = (roleCounts[role] ?? 0) + 1;
      }
      textLength += line.length;
    } catch {
      parseErrors += 1;
      textLength += line.length;
    }
  }

  const riskCounts = buildRiskCounts(raw);
  const risk = evaluateRisk(riskCounts, thresholds);
  const approxTokens = Math.round(textLength / 4);

  const detail: RiskDetail = {
    id: transcript.id,
    lineCount: lines.length,
    parsedLines: parsedLines.length,
    parseErrors,
    typeCounts,
    roleCounts,
    approxTokens,
    riskCounts,
    riskLevel: risk.level,
    shareCandidate: risk.shareCandidate,
    notes: risk.notes
  };

  return { detail, previewLines };
}

export async function buildRiskSummary(
  transcript: TranscriptMeta,
  thresholds: { secrets: number; pii: number; paths: number },
  maxPreviewLines: number
): Promise<RiskSummary> {
  const raw = await readFile(transcript.path, "utf8");
  const sampleLines = raw
    .split("\n")
    .filter((line) => line.trim())
    .slice(0, maxPreviewLines)
    .join("\n");
  const riskCounts = buildRiskCounts(sampleLines);
  const risk = evaluateRisk(riskCounts, thresholds);
  return {
    riskLevel: risk.level,
    shareCandidate: risk.shareCandidate,
    riskCounts,
    notes: risk.notes
  };
}
