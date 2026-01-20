const REDACTION_RULES = [
  // Secrets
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
    regex: /\b\d{3}-\d{2}-\d{4}\b/g,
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

const RESIDUE_RULES = [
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

const DEFAULT_ENTROPY_THRESHOLD = 4.0;

export function calculateEntropy(str) {
  if (!str || str.length === 0) return 0;
  const freq = new Map();
  for (const char of str) {
    freq.set(char, (freq.get(char) || 0) + 1);
  }
  let entropy = 0;
  const len = str.length;
  for (const count of freq.values()) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

export function detectHighEntropyStrings(
  text,
  threshold = DEFAULT_ENTROPY_THRESHOLD
) {
  const pattern = /\b[A-Za-z0-9_\-+=\/]{20,}\b/g;
  const results = [];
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

function parseCustomRegex(pattern) {
  const trimmed = pattern.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/") && trimmed.lastIndexOf("/") > 0) {
    const lastSlash = trimmed.lastIndexOf("/");
    const body = trimmed.slice(1, lastSlash);
    const flags = trimmed.slice(lastSlash + 1);
    return new RegExp(body, flags);
  }
  return new RegExp(trimmed, "g");
}

function applyRedaction(output, regex, replacement, report, id) {
  const matches = output.match(regex);
  if (!matches || matches.length === 0) return output;
  report.counts[id] = (report.counts[id] || 0) + matches.length;
  report.totalRedactions += matches.length;
  return output.replace(regex, replacement);
}

function buildEnabled(config) {
  const enabled = new Set();
  if (config.redactSecrets) enabled.add("secrets");
  if (config.redactPii) enabled.add("pii");
  if (config.redactPaths) enabled.add("paths");
  if (config.maskCodeBlocks) enabled.add("code_blocks");
  if (config.entropyDetection) enabled.add("entropy");
  if (config.customRegex && config.customRegex.length > 0) {
    enabled.add("custom");
  }
  return enabled;
}

export function parseJsonLines(raw) {
  const entries = [];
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

export function collectFieldPaths(entries, maxDepth = 2) {
  const counts = new Map();
  const walk = (value, prefix = "", depth = 0) => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      value.slice(0, 3).forEach((item) => walk(item, prefix, depth));
      return;
    }
    Object.entries(value).forEach(([key, val]) => {
      const path = prefix ? `${prefix}.${key}` : key;
      counts.set(path, (counts.get(path) || 0) + 1);
      if (depth < maxDepth && val && typeof val === "object") {
        walk(val, path, depth + 1);
      }
    });
  };
  entries.forEach((entry) => walk(entry));
  return Array.from(counts.entries())
    .map(([path, count]) => ({ path, count }))
    .sort((a, b) => b.count - a.count || a.path.localeCompare(b.path));
}

export function stripFieldsValue(value, stripSet, prefix = "") {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripFieldsValue(item, stripSet, prefix));
  }
  const output = {};
  Object.entries(value).forEach(([key, val]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (stripSet.has(path)) return;
    output[key] = stripFieldsValue(val, stripSet, path);
  });
  return output;
}

export function redactValue(value, config, report) {
  if (typeof value === "string") {
    return redactText(value, config, report);
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, config, report));
  }
  if (value && typeof value === "object") {
    const output = {};
    Object.entries(value).forEach(([key, val]) => {
      output[key] = redactValue(val, config, report);
    });
    return output;
  }
  return value;
}

export function redactText(input, config, report) {
  let output = input;
  const enabled = buildEnabled(config);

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
      } catch {
        report.customRegexErrors.push(pattern);
      }
    });
  }

  REDACTION_RULES.forEach((rule) => {
    if (!enabled.has(rule.category)) return;
    const regex = new RegExp(rule.regex.source, rule.regex.flags);
    output = applyRedaction(output, regex, rule.replacement, report, rule.id);
  });

  if (config.entropyDetection) {
    const threshold =
      config.entropyThreshold !== undefined
        ? config.entropyThreshold
        : DEFAULT_ENTROPY_THRESHOLD;
    const highEntropyMatches = detectHighEntropyStrings(output, threshold);
    for (const { match } of highEntropyMatches) {
      if (match.includes("<") && match.includes(">")) continue;
      if (/^[A-Fa-f0-9]+$/.test(match)) continue;
      output = output.replace(match, "<HIGH_ENTROPY_SECRET>");
      report.counts.entropy = (report.counts.entropy || 0) + 1;
      report.totalRedactions += 1;
    }
  }

  report.enabledCategories = Array.from(enabled);
  return output;
}

export function formatPreviewLine(entry) {
  if (entry && typeof entry === "object") {
    const obj = entry;
    const role = String(obj.role || obj.type || "");
    const content = obj.content || obj.text || obj.message || obj.summary;
    if (typeof content === "string") {
      return `${role ? `${role}: ` : ""}${content}`.slice(0, 300);
    }
    if (Array.isArray(content)) {
      const parts = content
        .map((item) => {
          if (typeof item === "string") return item;
          if (item && typeof item === "object") {
            if (typeof item.text === "string") return item.text;
            if (typeof item.type === "string") return `[${item.type}]`;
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
  return String(entry || "").slice(0, 300);
}

export function formatPreview(entries, maxLines, maxChars) {
  const lines = [];
  for (const entry of entries.slice(0, maxLines)) {
    const line = formatPreviewLine(entry);
    if (line) lines.push(line);
  }
  const preview = lines.join("\n");
  return preview.length > maxChars ? preview.slice(0, maxChars) : preview;
}

export function collectResidueWarnings(text, enabled) {
  const warnings = [];
  RESIDUE_RULES.forEach((rule) => {
    if (!enabled.has(rule.category)) return;
    const regex = new RegExp(rule.regex.source, rule.regex.flags);
    if (regex.test(text)) warnings.push(rule.message);
  });
  return warnings;
}

export function prepareSession(
  entries,
  config,
  stripFields,
  previewLines,
  previewChars
) {
  const report = {
    totalRedactions: 0,
    counts: {},
    enabledCategories: [],
    skippedLines: 0,
    residueWarnings: [],
    customRegexErrors: []
  };
  const fieldList = collectFieldPaths(entries);
  const stripSet = new Set(stripFields);
  const redactedEntries = entries.map((entry) => {
    const stripped =
      stripSet.size > 0 ? stripFieldsValue(entry, stripSet) : entry;
    return redactValue(stripped, config, report);
  });
  const previewOriginal = formatPreview(entries, previewLines, previewChars);
  const previewRedacted = formatPreview(
    redactedEntries,
    previewLines,
    previewChars
  );
  const rawLimit = Math.max(previewChars * 3, 12000);
  const rawRedactedFull = redactedEntries
    .map((entry) => JSON.stringify(entry))
    .join("\n");
  const rawTruncated = rawRedactedFull.length > rawLimit;
  const rawRedacted = rawTruncated
    ? rawRedactedFull.slice(0, rawLimit)
    : rawRedactedFull;
  const enabled = buildEnabled(config);
  report.enabledCategories = Array.from(enabled);
  report.residueWarnings = collectResidueWarnings(rawRedacted, enabled);
  return {
    entries,
    redactedEntries,
    previewOriginal,
    previewRedacted,
    rawRedacted,
    rawTruncated,
    redactionReport: report,
    fieldsPresent: fieldList,
    fieldsStripped: stripFields
  };
}
