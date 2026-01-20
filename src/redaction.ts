/**
 * Redaction module for transcript content.
 *
 * Provides redaction of sensitive data including:
 * - API keys and tokens (OpenAI, Anthropic, GitHub, AWS, etc.)
 * - Database URLs
 * - Private keys and JWTs
 * - PII (emails, phone numbers, SSN, credit cards, IPs)
 * - User paths (Unix and Windows)
 * - High-entropy strings (likely secrets)
 * - Custom regex patterns
 */

import { readFile, stat } from "fs/promises";

// Maximum file size for processing (100MB)
const MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024;

// ============================================================================
// Types
// ============================================================================

export type RedactionConfig = {
  redactSecrets: boolean;
  redactPii: boolean;
  redactPaths: boolean;
  maskCodeBlocks?: boolean;
  entropyDetection?: boolean;
  entropyThreshold?: number;
  customRegex?: string[];
};

export type RedactionReport = {
  totalRedactions: number;
  counts: Record<string, number>;
  enabledCategories: string[];
  skippedLines: number;
  residueWarnings: string[];
  customRegexErrors: string[];
};

// ============================================================================
// Helpers
// ============================================================================

/**
 * Build set of enabled redaction categories from config.
 * Extracted to avoid duplication across redactText, redactTranscript, prepareTranscript.
 */
export function buildEnabledCategories(config: RedactionConfig): Set<string> {
  const enabled = new Set<string>();
  if (config.redactSecrets) enabled.add("secrets");
  if (config.redactPii) enabled.add("pii");
  if (config.redactPaths) enabled.add("paths");
  if (config.maskCodeBlocks) enabled.add("code_blocks");
  if (config.entropyDetection) enabled.add("entropy");
  if (config.customRegex?.length) enabled.add("custom");
  return enabled;
}

// ============================================================================
// Redaction Rules
// ============================================================================

export const REDACTION_RULES = [
  // API Keys and Tokens
  {
    id: "openai_key",
    category: "secrets",
    regex: /sk-[A-Za-z0-9]{20,}/g,
    replacement: "<OPENAI_KEY>"
  },
  {
    id: "anthropic_key",
    category: "secrets",
    regex: /sk-ant-[A-Za-z0-9-]{10,}/g,
    replacement: "<ANTHROPIC_KEY>"
  },
  {
    id: "github_token",
    category: "secrets",
    regex: /ghp_[A-Za-z0-9]{30,}/g,
    replacement: "<GITHUB_TOKEN>"
  },
  {
    id: "github_token_classic",
    category: "secrets",
    regex: /gh[pousr]_[A-Za-z0-9]{36,}/g,
    replacement: "<GITHUB_TOKEN>"
  },
  {
    id: "aws_access_key",
    category: "secrets",
    regex: /AKIA[0-9A-Z]{16}/g,
    replacement: "<AWS_ACCESS_KEY>"
  },
  {
    id: "aws_secret_key",
    category: "secrets",
    regex: /(?<![A-Za-z0-9/+=])[A-Za-z0-9/+=]{40}(?![A-Za-z0-9/+=])/g,
    replacement: "<AWS_SECRET_KEY>"
  },
  {
    id: "slack_token",
    category: "secrets",
    regex: /xox[baprs]-[0-9A-Za-z-]{10,}/g,
    replacement: "<SLACK_TOKEN>"
  },
  {
    id: "stripe_key",
    category: "secrets",
    regex: /sk_live_[0-9a-zA-Z]{24,}/g,
    replacement: "<STRIPE_KEY>"
  },
  {
    id: "stripe_test_key",
    category: "secrets",
    regex: /sk_test_[0-9a-zA-Z]{24,}/g,
    replacement: "<STRIPE_TEST_KEY>"
  },
  // Database URLs
  {
    id: "postgres_url",
    category: "secrets",
    regex: /postgres(?:ql)?:\/\/[^\s"'`]+/gi,
    replacement: "<DATABASE_URL>"
  },
  {
    id: "mysql_url",
    category: "secrets",
    regex: /mysql:\/\/[^\s"'`]+/gi,
    replacement: "<DATABASE_URL>"
  },
  {
    id: "mongodb_url",
    category: "secrets",
    regex: /mongodb(?:\+srv)?:\/\/[^\s"'`]+/gi,
    replacement: "<DATABASE_URL>"
  },
  {
    id: "redis_url",
    category: "secrets",
    regex: /rediss?:\/\/[^\s"'`]+/gi,
    replacement: "<DATABASE_URL>"
  },
  // Private Keys
  {
    id: "private_key_pem",
    category: "secrets",
    regex:
      /-----BEGIN\s+(?:RSA\s+|EC\s+|OPENSSH\s+)?PRIVATE\s+KEY-----[\s\S]*?-----END\s+(?:RSA\s+|EC\s+|OPENSSH\s+)?PRIVATE\s+KEY-----/g,
    replacement: "<PRIVATE_KEY>"
  },
  // JWT Tokens
  {
    id: "jwt_token",
    category: "secrets",
    regex: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
    replacement: "<JWT_TOKEN>"
  },
  // PII
  {
    id: "email",
    category: "pii",
    regex: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
    replacement: "<EMAIL>"
  },
  {
    id: "phone_us",
    category: "pii",
    regex: /\+?1?[-.\s]?\(?[0-9]{3}\)?[-.\s]?[0-9]{3}[-.\s]?[0-9]{4}/g,
    replacement: "<PHONE>"
  },
  {
    id: "ssn",
    category: "pii",
    // Negative lookbehind to exclude dates (YYYY-MM-DD where first group would be month)
    regex: /(?<!\d{4}-)\b\d{3}-\d{2}-\d{4}\b/g,
    replacement: "<SSN>"
  },
  {
    id: "credit_card",
    category: "pii",
    regex: /\b(?:\d{4}[-\s]?){3}\d{4}\b/g,
    replacement: "<CREDIT_CARD>"
  },
  {
    id: "ip_address",
    category: "pii",
    regex:
      /\b(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\b/g,
    replacement: "<IP_ADDRESS>"
  },
  // Paths
  {
    id: "path_unix_user",
    category: "paths",
    regex: /\/(Users|home)\/[^/\\]+/g,
    replacement: "/$1/<USER>"
  },
  {
    id: "path_windows_user",
    category: "paths",
    regex: /([A-Za-z]):\\Users\\[^\\]+/g,
    replacement: "$1:\\Users\\<USER>"
  }
];

export const RESIDUE_RULES = [
  // Secrets
  {
    id: "token_like",
    category: "secrets",
    regex: /sk-[A-Za-z0-9]{20,}/g,
    message: "OpenAI/Anthropic key-like strings remain."
  },
  {
    id: "aws_key_like",
    category: "secrets",
    regex: /AKIA[0-9A-Z]{16}/g,
    message: "AWS access key-like strings remain."
  },
  {
    id: "jwt_like",
    category: "secrets",
    regex: /eyJ[A-Za-z0-9_-]{20,}\./g,
    message: "JWT-like strings remain."
  },
  {
    id: "database_url_like",
    category: "secrets",
    regex: /(?:postgres|mysql|mongodb|redis)s?:\/\//gi,
    message: "Database URL-like strings remain."
  },
  {
    id: "private_key_like",
    category: "secrets",
    regex: /-----BEGIN.*PRIVATE.*KEY-----/g,
    message: "Private key-like strings remain."
  },
  // PII
  {
    id: "email_like",
    category: "pii",
    regex: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
    message: "Email-like strings remain."
  },
  {
    id: "ssn_like",
    category: "pii",
    regex: /\b\d{3}-\d{2}-\d{4}\b/g,
    message: "SSN-like strings remain."
  },
  {
    id: "credit_card_like",
    category: "pii",
    regex: /\b(?:\d{4}[-\s]?){3}\d{4}\b/g,
    message: "Credit card-like strings remain."
  },
  // Paths
  {
    id: "path_unix_like",
    category: "paths",
    regex: /\/(Users|home)\/[^/\\]+/g,
    message: "Unix path-like strings remain."
  },
  {
    id: "path_windows_like",
    category: "paths",
    regex: /[A-Za-z]:\\Users\\[^\\]+/g,
    message: "Windows path-like strings remain."
  }
];

// ============================================================================
// Entropy Detection
// ============================================================================

const DEFAULT_ENTROPY_THRESHOLD = 4.0;

/**
 * Calculate Shannon entropy of a string.
 * Higher entropy (>4.0) suggests random/secret data.
 */
export function calculateEntropy(str: string): number {
  if (!str || str.length === 0) return 0;
  const freq = new Map<string, number>();
  for (const char of str) {
    freq.set(char, (freq.get(char) ?? 0) + 1);
  }
  let entropy = 0;
  const len = str.length;
  for (const count of freq.values()) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

/**
 * Detect high-entropy strings that might be secrets.
 * Returns matches with their entropy values.
 */
export function detectHighEntropyStrings(
  text: string,
  threshold = DEFAULT_ENTROPY_THRESHOLD
): Array<{ match: string; entropy: number; start: number }> {
  const pattern = /\b[A-Za-z0-9_\-+=\/]{20,}\b/g;
  const results: Array<{ match: string; entropy: number; start: number }> = [];
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const entropy = calculateEntropy(match[0]);
    if (entropy >= threshold) {
      results.push({
        match: match[0],
        entropy,
        start: match.index
      });
    }
  }
  return results;
}

// ============================================================================
// Redaction Functions
// ============================================================================

// Valid regex flags
const VALID_REGEX_FLAGS = /^[gimsuy]*$/;

export function parseCustomRegex(pattern: string): RegExp | null {
  const trimmed = pattern.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/") && trimmed.lastIndexOf("/") > 0) {
    const lastSlash = trimmed.lastIndexOf("/");
    const body = trimmed.slice(1, lastSlash);
    const flags = trimmed.slice(lastSlash + 1);
    // Validate flags before creating RegExp
    if (flags && !VALID_REGEX_FLAGS.test(flags)) {
      throw new Error(`Invalid regex flags: ${flags}`);
    }
    return new RegExp(body, flags || "g");
  }
  return new RegExp(trimmed, "g");
}

export function applyRedaction(
  output: string,
  regex: RegExp,
  replacement: string,
  report: RedactionReport,
  id: string
): string {
  const matches = output.match(regex);
  if (!matches || matches.length === 0) return output;
  report.counts[id] = (report.counts[id] ?? 0) + matches.length;
  report.totalRedactions += matches.length;
  return output.replace(regex, replacement);
}

export function redactText(
  input: string,
  config: RedactionConfig,
  report: RedactionReport
): string {
  let output = input;
  const enabled = buildEnabledCategories(config);

  if (config.maskCodeBlocks) {
    output = applyRedaction(
      output,
      /```[\s\S]*?```/g,
      "```<REDACTED_CODE_BLOCK>```",
      report,
      "code_blocks"
    );
  }

  if (config.customRegex && config.customRegex.length > 0) {
    config.customRegex.forEach((pattern, index) => {
      if (!pattern.trim()) return;
      try {
        const regex = parseCustomRegex(pattern);
        if (!regex) return;
        output = applyRedaction(
          output,
          regex,
          "<CUSTOM_REDACTED>",
          report,
          `custom:${index + 1}`
        );
      } catch (error) {
        report.customRegexErrors.push(pattern);
      }
    });
  }

  REDACTION_RULES.forEach((rule) => {
    if (!enabled.has(rule.category)) return;
    const regex = new RegExp(rule.regex.source, rule.regex.flags);
    output = applyRedaction(output, regex, rule.replacement, report, rule.id);
  });

  // Entropy-based detection for remaining high-entropy strings
  if (config.entropyDetection) {
    const threshold = config.entropyThreshold ?? DEFAULT_ENTROPY_THRESHOLD;
    const highEntropyMatches = detectHighEntropyStrings(output, threshold);
    for (const { match } of highEntropyMatches) {
      // Skip if already redacted (contains placeholder markers)
      if (match.includes("<") && match.includes(">")) continue;
      // Skip common false positives
      if (/^[A-Fa-f0-9]+$/.test(match)) continue; // Pure hex (likely hashes)
      output = output.replace(match, "<HIGH_ENTROPY_SECRET>");
      report.counts["entropy"] = (report.counts["entropy"] ?? 0) + 1;
      report.totalRedactions += 1;
    }
  }

  report.enabledCategories = Array.from(enabled);
  return output;
}

export function redactValue(
  value: unknown,
  config: RedactionConfig,
  report: RedactionReport
): unknown {
  if (typeof value === "string") {
    return redactText(value, config, report);
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, config, report));
  }
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    Object.entries(value as Record<string, unknown>).forEach(([key, val]) => {
      output[key] = redactValue(val, config, report);
    });
    return output;
  }
  return value;
}

// ============================================================================
// JSONL Processing
// ============================================================================

export function parseJsonLines(raw: string): {
  entries: unknown[];
  errors: number;
} {
  const entries: unknown[] = [];
  let errors = 0;
  raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => {
      try {
        entries.push(JSON.parse(line));
      } catch {
        errors += 1;
      }
    });
  return { entries, errors };
}

export function collectFieldPaths(
  value: unknown,
  counts: Map<string, number>,
  prefix = "",
  depth = 0,
  maxDepth = 2
) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.slice(0, 3).forEach((item) => {
      collectFieldPaths(item, counts, prefix, depth, maxDepth);
    });
    return;
  }
  Object.entries(value as Record<string, unknown>).forEach(([key, val]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    counts.set(path, (counts.get(path) ?? 0) + 1);
    if (depth < maxDepth && val && typeof val === "object") {
      collectFieldPaths(val, counts, path, depth + 1, maxDepth);
    }
  });
}

export function stripFieldsValue(
  value: unknown,
  stripSet: Set<string>,
  prefix = ""
): unknown {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripFieldsValue(item, stripSet, prefix));
  }
  const output: Record<string, unknown> = {};
  Object.entries(value as Record<string, unknown>).forEach(([key, val]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (stripSet.has(path)) return;
    output[key] = stripFieldsValue(val, stripSet, path);
  });
  return output;
}

// ============================================================================
// Preview Formatting
// ============================================================================

export function formatPreviewLine(entry: unknown): string {
  if (entry && typeof entry === "object") {
    const obj = entry as Record<string, unknown>;
    const role = String(obj.role ?? obj.type ?? "");
    const content = obj.content ?? obj.text ?? obj.message ?? obj.summary;
    if (typeof content === "string") {
      return `${role ? `${role}: ` : ""}${content}`.slice(0, 300);
    }
    if (Array.isArray(content)) {
      const parts = content
        .map((item) => {
          if (typeof item === "string") return item;
          if (item && typeof item === "object") {
            const inner = item as Record<string, unknown>;
            if (typeof inner.text === "string") return inner.text;
            if (typeof inner.type === "string") return `[${inner.type}]`;
          }
          return "";
        })
        .filter(Boolean)
        .join(" ");
      if (parts) {
        return `${role ? `${role}: ` : ""}${parts}`.slice(0, 300);
      }
    }
    const fallback = JSON.stringify(entry);
    return fallback ? fallback.slice(0, 300) : "";
  }
  return String(entry ?? "").slice(0, 300);
}

export function formatPreview(
  entries: unknown[],
  maxLines: number,
  maxChars: number
): string {
  const lines: string[] = [];
  for (const entry of entries.slice(0, maxLines)) {
    const line = formatPreviewLine(entry);
    if (line) lines.push(line);
  }
  const preview = lines.join("\n");
  return preview.length > maxChars ? preview.slice(0, maxChars) : preview;
}

export function collectResidueWarnings(
  text: string,
  enabled: Set<string>
): string[] {
  const warnings: string[] = [];
  RESIDUE_RULES.forEach((rule) => {
    if (!enabled.has(rule.category)) return;
    const regex = new RegExp(rule.regex.source, rule.regex.flags);
    if (regex.test(text)) {
      warnings.push(rule.message);
    }
  });
  return warnings;
}

// ============================================================================
// Transcript Redaction
// ============================================================================

export async function redactTranscript(
  path: string,
  config: RedactionConfig,
  stripFields?: string[],
  residueSampleChars = 200000,
  maxSizeBytes = MAX_FILE_SIZE_BYTES
): Promise<{ lines: string[]; report: RedactionReport }> {
  // Check file size before loading
  const fileStats = await stat(path);
  if (fileStats.size > maxSizeBytes) {
    throw new Error(
      `File size ${fileStats.size} bytes exceeds maximum ${maxSizeBytes} bytes`
    );
  }
  const raw = await readFile(path, "utf8");
  const lines = raw.split("\n").filter((line) => line.trim());
  const report: RedactionReport = {
    totalRedactions: 0,
    counts: {},
    enabledCategories: [],
    skippedLines: 0,
    residueWarnings: [],
    customRegexErrors: []
  };
  const stripSet = new Set(stripFields ?? []);
  const output: string[] = [];

  for (const line of lines) {
    try {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      const stripped =
        stripSet.size > 0 ? stripFieldsValue(parsed, stripSet) : parsed;
      const redacted = redactValue(stripped, config, report);
      output.push(JSON.stringify(redacted));
    } catch (error) {
      report.skippedLines += 1;
    }
  }

  const enabled = buildEnabledCategories(config);
  report.enabledCategories = Array.from(enabled);
  const sampleSize = Math.max(0, residueSampleChars);
  report.residueWarnings = collectResidueWarnings(
    output.join("\n").slice(0, sampleSize),
    enabled
  );

  return { lines: output, report };
}

export async function prepareTranscript(
  path: string,
  config: RedactionConfig,
  stripFields: string[],
  previewLines: number,
  previewChars: number,
  rawPreviewLimit: number,
  maxSizeBytes = MAX_FILE_SIZE_BYTES
): Promise<{
  previewOriginal: string;
  previewRedacted: string;
  rawRedacted: string;
  rawTruncated: boolean;
  report: RedactionReport;
  fieldsPresent: Array<{ path: string; count: number }>;
  fieldsStripped: string[];
  redactedEntries: unknown[];
}> {
  // Check file size before loading
  const fileStats = await stat(path);
  if (fileStats.size > maxSizeBytes) {
    throw new Error(
      `File size ${fileStats.size} bytes exceeds maximum ${maxSizeBytes} bytes`
    );
  }
  const raw = await readFile(path, "utf8");
  const parsed = parseJsonLines(raw);
  const report: RedactionReport = {
    totalRedactions: 0,
    counts: {},
    enabledCategories: [],
    skippedLines: parsed.errors,
    residueWarnings: [],
    customRegexErrors: []
  };

  const fieldCounts = new Map<string, number>();
  parsed.entries.forEach((entry) =>
    collectFieldPaths(entry, fieldCounts, "", 0, 2)
  );
  const fieldsPresent = Array.from(fieldCounts.entries())
    .map(([path, count]) => ({ path, count }))
    .sort((a, b) => b.count - a.count || a.path.localeCompare(b.path));

  const stripSet = new Set(stripFields);
  const redactedEntries: unknown[] = [];
  parsed.entries.forEach((entry) => {
    const stripped =
      stripSet.size > 0 ? stripFieldsValue(entry, stripSet) : entry;
    const redacted = redactValue(stripped, config, report);
    redactedEntries.push(redacted);
  });

  const previewOriginal = formatPreview(
    parsed.entries,
    previewLines,
    previewChars
  );
  const previewRedacted = formatPreview(
    redactedEntries,
    previewLines,
    previewChars
  );
  const rawLimit = Math.max(previewChars * 3, rawPreviewLimit);
  const rawRedactedFull = redactedEntries
    .map((entry) => JSON.stringify(entry))
    .join("\n");
  const rawTruncated = rawRedactedFull.length > rawLimit;
  const rawRedacted = rawTruncated
    ? rawRedactedFull.slice(0, rawLimit)
    : rawRedactedFull;

  const enabled = buildEnabledCategories(config);
  report.enabledCategories = Array.from(enabled);
  report.residueWarnings = collectResidueWarnings(rawRedacted, enabled);

  return {
    previewOriginal,
    previewRedacted,
    rawRedacted,
    rawTruncated,
    report,
    fieldsPresent,
    fieldsStripped: stripFields,
    redactedEntries
  };
}
