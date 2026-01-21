# @agentwatch/review

Review, redact, and analyze AI agent transcripts for safe sharing.

## Status

**Version**: 0.1.0 (early development)

**Users**: 1 (the author)

**Testing**:
- Unit tests: ~800 lines covering redaction rules, risk analysis, and core APIs
- E2E tests: Standalone server API tests + Playwright tests for the web UI
- Manual testing still needed for: interactive redaction workflows, edge cases with unusual transcript formats

**What works well**: Redaction patterns, risk scoring, standalone server, basic web UI for browsing transcripts

**Known gaps**: Not yet published to npm, web UI polish, documentation for advanced use cases

## Features

- **Redaction**: Remove secrets (API keys, tokens), PII (emails, phone numbers, SSN), and user paths
- **Risk Analysis**: Score transcripts for sharing readiness
- **Entropy Detection**: Find high-entropy strings that may be secrets
- **Web UI**: Browser-based transcript review interface
- **Standalone Server**: Run locally to review transcripts from Claude Code, Codex CLI, and Gemini CLI

## Installation

**From source** (recommended for now):

See [Setup (From Source)](#setup-from-source) below.

**From npm** (coming soon):

```bash
bun add @agentwatch/review
# or
npm install @agentwatch/review
```

## Requirements

- Library API: Node >= 18
- Standalone server/CLI: Bun >= 1.0 (uses `Bun.serve`)

## Quick Start

### As a Library

```typescript
import { redactText, buildRiskCounts, evaluateRisk, REDACTION_RULES } from "@agentwatch/review";

// Redact sensitive content from text
const config = {
  redactSecrets: true,
  redactPii: true,
  redactPaths: true
};

const report = {
  totalRedactions: 0,
  counts: {},
  enabledCategories: [],
  skippedLines: 0,
  residueWarnings: [],
  customRegexErrors: []
};

const redacted = redactText(
  "My API key is sk-abc123... and email is user@example.com",
  config,
  report
);

console.log(redacted);
// "My API key is <OPENAI_KEY> and email is <EMAIL>"
console.log(report.totalRedactions);
// 2
```

### Risk Analysis

```typescript
import { buildRiskCounts, evaluateRisk } from "@agentwatch/review";

const text = `
  API key: sk-abc123456789...
  Email: user@example.com
  Path: /Users/john/projects
`;

const counts = buildRiskCounts(text);
// { secrets: 1, pii: 1, paths: 1 }

const risk = evaluateRisk(counts, { secrets: 1, pii: 3, paths: 5 });
// { level: "high", notes: ["Secrets detected"], shareCandidate: false }
```

### Standalone Server

Run the review server to browse and redact transcripts locally:

```bash
# Start the server from a clone
bun run dev

# Or with custom paths
bun run src/standalone.ts --port 9000 --claude ~/.claude/projects

# From the published package (requires Bun on PATH)
agentwatch-review --port 9000
```

Then open http://localhost:8800 in your browser.

**Server Flags**:
- `--port <n>` - Port to listen on (default: 8800)
- `--cors <origins>` - Comma-separated CORS allowlist
- `--cors-any` - Allow any CORS origin (**unsafe, dev-only**)
- `--allow-any-path` - Allow reading any local path (**unsafe**)

For real-world usage patterns and edge cases, read `test/review.unit.test.ts` and `test/standalone.e2e.test.ts`.

## Redaction Rules

Built-in patterns for:

| Category | Patterns |
|----------|----------|
| **Secrets** | OpenAI keys, Anthropic keys, GitHub tokens, AWS keys, Slack tokens, Stripe keys, database URLs, private keys, JWTs |
| **PII** | Email addresses, US phone numbers, SSN, credit cards, IP addresses |
| **Paths** | Unix user paths (`/Users/...`, `/home/...`), Windows user paths |

> **Note on AWS Secret Keys**: The AWS secret key pattern matches any 40-character base64 string, which may produce false positives on SHA256 hashes, session tokens, or other encoded data. This is intentional (conservative) - review flagged items before sharing.

### Custom Regex

```typescript
const config = {
  redactSecrets: true,
  redactPii: true,
  redactPaths: true,
  customRegex: [
    "/internal-project-\\d+/g",  // Custom pattern
    "secret_[a-z]+",             // Without slashes = auto 'g' flag
  ]
};
```

### Entropy Detection

Enable entropy-based detection to find high-entropy strings that may be secrets:

```typescript
import { detectHighEntropyStrings, calculateEntropy } from "@agentwatch/review";

const config = {
  redactSecrets: true,
  redactPii: true,
  redactPaths: true,
  entropyDetection: true,
  entropyThreshold: 4.0  // Default threshold
};

// Or use directly
const entropy = calculateEntropy("randomStr1ng!");  // ~3.7
const secrets = detectHighEntropyStrings(text, 4.0);
```

## Redaction Profiles

Built-in profiles for common use cases:

```typescript
import { DEFAULT_PROFILES } from "@agentwatch/review";

// Available profiles:
// - minimal: Only obvious secrets (API keys, tokens)
// - standard: Secrets + PII, keep paths
// - strict: Secrets + PII + user paths
// - paranoid: Maximum redaction with entropy detection
```

## API Reference

### Redaction

```typescript
// Redact text content
redactText(input: string, config: RedactionConfig, report: RedactionReport): string

// Redact any value (strings, arrays, objects)
redactValue(value: unknown, config: RedactionConfig, report: RedactionReport): unknown

// Redact a full transcript file
redactTranscript(path: string, config: RedactionConfig, stripFields?: string[]): Promise<{ lines: string[], report: RedactionReport }>

// Prepare transcript with preview
prepareTranscript(path: string, config: RedactionConfig, stripFields: string[], previewLines: number, previewChars: number, rawPreviewLimit: number): Promise<PrepareResult>
```

### Risk Analysis

```typescript
// Count risk indicators in text
buildRiskCounts(text: string): RiskCounts

// Evaluate risk level
evaluateRisk(counts: RiskCounts, thresholds: Thresholds): RiskEvaluation

// Analyze a transcript file
analyzeTranscriptRisk(transcript: TranscriptMeta, thresholds: Thresholds, previewLimit: number): Promise<{ detail: RiskDetail, previewLines: string[] }>
```

### Types

```typescript
type RedactionConfig = {
  redactSecrets: boolean;
  redactPii: boolean;
  redactPaths: boolean;
  maskCodeBlocks?: boolean;
  entropyDetection?: boolean;
  entropyThreshold?: number;
  customRegex?: string[];
};

type RiskLevel = "low" | "medium" | "high";

type RiskEvaluation = {
  level: RiskLevel;
  notes: string[];
  shareCandidate: boolean;
};
```

## Web UI

The package includes a browser-based review interface at `web/index.html`. Features:

- Load transcripts from local files or the standalone server
- Preview original vs redacted content side-by-side
- Configure redaction settings interactively
- Export redacted transcripts

## Setup (From Source)

This package depends on `@agentwatch/parsing`. Clone both repos as siblings:

```bash
# Clone both repos side by side
git clone https://github.com/nmvg/agentwatch-parsing.git
git clone https://github.com/nmvg/agentwatch-review.git

# Install and build parsing first
cd agentwatch-parsing
bun install
bun run build

# Then install and build review
cd ../agentwatch-review
bun install
bun run build

# Run the server
bun run start
```

For local development, use `bun run dev`.

## Tests and Coverage

```bash
bun test
bun test --coverage --coverage-reporter=text,lcov
```

Coverage reports are written to `coverage/` (lcov output at `coverage/lcov.info`).

## Dependencies

- `@agentwatch/parsing` - For transcript parsing in standalone server
- `hono` - Lightweight web framework for standalone server
- `zod` - Schema validation

## License

MIT
