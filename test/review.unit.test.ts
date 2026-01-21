import { expect, test, describe } from "bun:test";
import { mkdtemp, writeFile, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import {
  redactText,
  redactValue,
  redactTranscript,
  prepareTranscript,
  calculateEntropy,
  parseCustomRegex,
  buildEnabledCategories,
  buildRiskCounts,
  evaluateRisk,
  buildRiskSummary,
  analyzeTranscriptRisk,
  REDACTION_RULES,
  DEFAULT_PROFILES,
  ReviewVerdictSchema,
  ReviewAnnotationSchema,
  QualityScoreSchema,
  type RedactionConfig,
  type RedactionReport
} from "../src";

function createReport(): RedactionReport {
  return {
    totalRedactions: 0,
    counts: {},
    enabledCategories: [],
    skippedLines: 0,
    residueWarnings: [],
    customRegexErrors: []
  };
}

async function writeTempTranscript(lines: string[]) {
  const dir = await mkdtemp(join(tmpdir(), "agentwatch-review-"));
  const filePath = join(dir, "transcript.jsonl");
  await writeFile(filePath, lines.join("\n"));
  return { dir, filePath };
}

describe("redaction", () => {
  // --- API Keys ---
  test("redacts OpenAI API keys", () => {
    const text = "My key is sk-1234567890abcdefghijklmnopqrstuvwxyz";
    const config: RedactionConfig = { redactSecrets: true, redactPii: false, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<OPENAI_KEY>");
    expect(result).not.toContain("sk-1234567890");
  });

  test("redacts Anthropic API keys", () => {
    const text = "Key: sk-ant-api01-abcdefghijklmnop";
    const config: RedactionConfig = { redactSecrets: true, redactPii: false, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<ANTHROPIC_KEY>");
  });

  test("redacts GitHub tokens", () => {
    const text = "Token: ghp_abcdefghijklmnopqrstuvwxyz123456";
    const config: RedactionConfig = { redactSecrets: true, redactPii: false, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<GITHUB_TOKEN>");
  });

  test("redacts AWS access keys", () => {
    const text = "AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE";
    const config: RedactionConfig = { redactSecrets: true, redactPii: false, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<AWS_ACCESS_KEY>");
    expect(result).not.toContain("AKIAIOSFODNN7EXAMPLE");
  });

  test("redacts Slack tokens", () => {
    const text = "SLACK_TOKEN=xoxb-123456789012-abcdefghij";
    const config: RedactionConfig = { redactSecrets: true, redactPii: false, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<SLACK_TOKEN>");
  });

  test("redacts Stripe live keys", () => {
    // Build key dynamically to avoid GitHub secret scanning (these are fake test values)
    const text = `stripe_key: ${"sk_live"}_${"FakeTestKeyForUnitTestsX"}`;
    const config: RedactionConfig = { redactSecrets: true, redactPii: false, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<STRIPE_KEY>");
    expect(result).not.toContain("sk_live_");
  });

  test("redacts Stripe test keys", () => {
    // Build key dynamically to avoid GitHub secret scanning (these are fake test values)
    const text = `stripe_test: ${"sk_test"}_${"FakeTestKeyForUnitTestsX"}`;
    const config: RedactionConfig = { redactSecrets: true, redactPii: false, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<STRIPE_TEST_KEY>");
  });

  // --- Database URLs ---
  test("redacts PostgreSQL URLs", () => {
    const text = "DATABASE_URL=postgres://user:password@localhost:5432/mydb";
    const config: RedactionConfig = { redactSecrets: true, redactPii: false, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<DATABASE_URL>");
    expect(result).not.toContain("password");
  });

  test("redacts MySQL URLs", () => {
    const text = "mysql://admin:secret@db.example.com/production";
    const config: RedactionConfig = { redactSecrets: true, redactPii: false, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<DATABASE_URL>");
  });

  test("redacts MongoDB URLs", () => {
    const text = "mongodb+srv://user:pass@cluster.mongodb.net/test";
    const config: RedactionConfig = { redactSecrets: true, redactPii: false, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<DATABASE_URL>");
  });

  test("redacts Redis URLs", () => {
    const text = "redis://default:mypassword@redis.example.com:6379";
    const config: RedactionConfig = { redactSecrets: true, redactPii: false, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<DATABASE_URL>");
  });

  // --- Private Keys and JWTs ---
  test("redacts PEM private keys", () => {
    const text = `-----BEGIN RSA PRIVATE KEY-----
MIIEpAIBAAKCAQEA0Z3VS5JJcds3xfn/ygWyF8PbnGy...
-----END RSA PRIVATE KEY-----`;
    const config: RedactionConfig = { redactSecrets: true, redactPii: false, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<PRIVATE_KEY>");
    expect(result).not.toContain("MIIEpAIBAAKCAQEA");
  });

  test("redacts JWT tokens", () => {
    const text = "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";
    const config: RedactionConfig = { redactSecrets: true, redactPii: false, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<JWT_TOKEN>");
    expect(result).not.toContain("eyJhbGciOiJIUzI1NiI");
  });

  // --- PII ---
  test("redacts email addresses", () => {
    const text = "Contact me at user@example.com";
    const config: RedactionConfig = { redactSecrets: false, redactPii: true, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<EMAIL>");
    expect(result).not.toContain("user@example.com");
  });

  test("redacts phone numbers", () => {
    const text = "Call me at 555-123-4567";
    const config: RedactionConfig = { redactSecrets: false, redactPii: true, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<PHONE>");
  });

  test("redacts credit card numbers", () => {
    const text = "Card: 4111-1111-1111-1111";
    const config: RedactionConfig = { redactSecrets: false, redactPii: true, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<CREDIT_CARD>");
    expect(result).not.toContain("4111");
  });

  test("redacts IP addresses", () => {
    const text = "Server IP: 192.168.1.100";
    const config: RedactionConfig = { redactSecrets: false, redactPii: true, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<IP_ADDRESS>");
    expect(result).not.toContain("192.168.1.100");
  });

  // --- Paths ---
  test("redacts Unix user paths", () => {
    const text = "File is at /Users/johndoe/Documents/secret.txt";
    const config: RedactionConfig = { redactSecrets: false, redactPii: false, redactPaths: true };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<USER>");
    expect(result).not.toContain("johndoe");
  });

  test("redacts Linux home paths", () => {
    const text = "Config at /home/developer/.config/app";
    const config: RedactionConfig = { redactSecrets: false, redactPii: false, redactPaths: true };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<USER>");
    expect(result).not.toContain("developer");
  });

  test("redacts Windows user paths", () => {
    const text = "File at C:\\Users\\Administrator\\Documents\\secret.docx";
    const config: RedactionConfig = { redactSecrets: false, redactPii: false, redactPaths: true };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<USER>");
    expect(result).not.toContain("Administrator");
  });

  test("respects disabled categories", () => {
    const text = "sk-1234567890abcdefghijklmnopqrstuvwxyz and user@example.com";
    const config: RedactionConfig = { redactSecrets: false, redactPii: false, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("sk-1234567890");
    expect(result).toContain("user@example.com");
  });

  test("counts redactions correctly", () => {
    const text = "Keys: sk-1234567890abcdefghijklmnopqrstuvwxyz and ghp_abcdefghijklmnopqrstuvwxyz123456";
    const config: RedactionConfig = { redactSecrets: true, redactPii: false, redactPaths: false };
    const report = createReport();
    redactText(text, config, report);
    expect(report.counts.openai_key).toBe(1);
    expect(report.counts.github_token).toBe(1);
  });

  test("redacts high-entropy strings when enabled", () => {
    const token = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";
    const text = `Token: ${token}`;
    const config: RedactionConfig = {
      redactSecrets: false,
      redactPii: false,
      redactPaths: false,
      entropyDetection: true,
      entropyThreshold: 3.5
    };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<HIGH_ENTROPY_SECRET>");
    expect(report.counts.entropy).toBe(1);
  });

  test("masks code blocks when enabled", () => {
    const text = "```js\nconst key = \"sk-1234567890abcdefghijklmnop\";\n```";
    const config: RedactionConfig = {
      redactSecrets: true,
      redactPii: false,
      redactPaths: false,
      maskCodeBlocks: true
    };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("```<REDACTED_CODE_BLOCK>```");
    expect(report.counts.code_blocks).toBe(1);
  });
});

describe("entropy", () => {
  test("calculates entropy for random strings", () => {
    const highEntropy = "aB3$xY9!kL2@mN5#pQ8";
    const lowEntropy = "aaaaaaaaaaaaaaaaaaa";

    const high = calculateEntropy(highEntropy);
    const low = calculateEntropy(lowEntropy);

    expect(high).toBeGreaterThan(3);
    expect(low).toBeLessThan(1);
  });
});

describe("transcripts", () => {
  test("redacts transcript files and reports skipped lines", async () => {
    const lines = [
      JSON.stringify({ role: "user", content: "Hello" }),
      "not-json",
      JSON.stringify({
        role: "assistant",
        content: "Key sk-1234567890abcdefghijklmnopqrstuvwxyz"
      })
    ];
    const { dir, filePath } = await writeTempTranscript(lines);
    try {
      const config: RedactionConfig = {
        redactSecrets: true,
        redactPii: false,
        redactPaths: false
      };
      const result = await redactTranscript(filePath, config);
      expect(result.report.skippedLines).toBe(1);
      expect(result.lines.join("\n")).toContain("<OPENAI_KEY>");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("prepares transcript previews and strips fields", async () => {
    const lines = [
      JSON.stringify({
        role: "user",
        content: "Hello",
        metadata: { path: "/Users/jane/projects/app" }
      }),
      JSON.stringify({
        role: "assistant",
        content: "Key sk-1234567890abcdefghijklmnopqrstuvwxyz"
      })
    ];
    const { dir, filePath } = await writeTempTranscript(lines);
    try {
      const config: RedactionConfig = {
        redactSecrets: true,
        redactPii: false,
        redactPaths: true
      };
      const result = await prepareTranscript(
        filePath,
        config,
        ["metadata"],
        5,
        1000,
        5000
      );
      const first = result.redactedEntries[0] as Record<string, unknown>;
      expect(first.metadata).toBeUndefined();
      expect(result.previewRedacted).toContain("<OPENAI_KEY>");
      expect(result.report.skippedLines).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("rules", () => {
  test("has all required rule categories", () => {
    const categories = new Set(REDACTION_RULES.map(r => r.category));
    expect(categories.has("secrets")).toBe(true);
    expect(categories.has("pii")).toBe(true);
    expect(categories.has("paths")).toBe(true);
  });

  test("all rules have required fields", () => {
    for (const rule of REDACTION_RULES) {
      expect(rule.id).toBeDefined();
      expect(rule.category).toBeDefined();
      expect(rule.regex).toBeDefined();
      expect(rule.replacement).toBeDefined();
    }
  });
});

describe("profiles", () => {
  test("has all default profiles", () => {
    const ids = DEFAULT_PROFILES.map(p => p.id);
    expect(ids).toContain("minimal");
    expect(ids).toContain("standard");
    expect(ids).toContain("strict");
    expect(ids).toContain("paranoid");
  });

  test("all profiles have required config", () => {
    for (const profile of DEFAULT_PROFILES) {
      expect(profile.config.redactSecrets).toBeDefined();
      expect(profile.config.redactPii).toBeDefined();
      expect(profile.config.redactPaths).toBeDefined();
    }
  });
});

describe("risk analysis", () => {
  test("buildRiskCounts aggregates categories", () => {
    const text = [
      "Key sk-1234567890abcdefghijklmnop",
      "Email user@example.com",
      "Path /Users/jane/projects"
    ].join("\n");
    const counts = buildRiskCounts(text);
    expect(counts.secrets).toBeGreaterThanOrEqual(1);
    expect(counts.pii).toBeGreaterThanOrEqual(1);
    expect(counts.paths).toBeGreaterThanOrEqual(1);
  });

  test("evaluateRisk returns high when secrets exceed threshold", () => {
    const result = evaluateRisk({ secrets: 1 }, { secrets: 1, pii: 5, paths: 5 });
    expect(result.level).toBe("high");
    expect(result.shareCandidate).toBe(false);
    expect(result.notes).toContain("Secrets detected");
  });

  test("buildRiskSummary respects preview line limits", async () => {
    // Use a key without digits that look like phone numbers
    const lines = [
      JSON.stringify({ role: "user", content: "Key sk-abcdefghijklmnopqrstuvwxyz" }),
      JSON.stringify({ role: "user", content: "Email user@example.com" })
    ];
    const { dir, filePath } = await writeTempTranscript(lines);
    try {
      const transcript = {
        id: "custom:test",
        agent: "custom",
        path: filePath,
        name: "transcript.jsonl",
        projectDir: null,
        modifiedAt: Date.now(),
        sizeBytes: 0,
        messageCount: null,
        startTime: null,
        endTime: null
      };
      const summary = await buildRiskSummary(transcript, { secrets: 1, pii: 1, paths: 1 }, 1);
      expect(summary.riskCounts.secrets).toBeGreaterThanOrEqual(1);
      expect(summary.riskCounts.pii ?? 0).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("analyzeTranscriptRisk reports parse errors", async () => {
    const lines = [
      "not-json",
      JSON.stringify({ role: "assistant", content: "All good" })
    ];
    const { dir, filePath } = await writeTempTranscript(lines);
    try {
      const transcript = {
        id: "custom:test",
        agent: "custom",
        path: filePath,
        name: "transcript.jsonl",
        projectDir: null,
        modifiedAt: Date.now(),
        sizeBytes: 0,
        messageCount: null,
        startTime: null,
        endTime: null
      };
      const { detail } = await analyzeTranscriptRisk(
        transcript,
        { secrets: 1, pii: 1, paths: 1 },
        10
      );
      expect(detail.lineCount).toBe(2);
      expect(detail.parseErrors).toBe(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("types", () => {
  test("ReviewVerdictSchema validates verdicts", () => {
    expect(ReviewVerdictSchema.safeParse("unreviewed").success).toBe(true);
    expect(ReviewVerdictSchema.safeParse("approved").success).toBe(true);
    expect(ReviewVerdictSchema.safeParse("rejected").success).toBe(true);
    expect(ReviewVerdictSchema.safeParse("flagged").success).toBe(true);
    expect(ReviewVerdictSchema.safeParse("invalid").success).toBe(false);
  });

  test("ReviewAnnotationSchema validates annotations", () => {
    const annotation = {
      transcriptId: "claude:test",
      transcriptPath: "/test/path.jsonl",
      verdict: "approved",
      tags: ["good", "helpful"],
      notes: "Great response",
      reviewedAt: "2024-01-01T00:00:00.000Z"
    };
    expect(ReviewAnnotationSchema.safeParse(annotation).success).toBe(true);
  });

  test("QualityScoreSchema validates scores", () => {
    const score = {
      overall: 4,
      helpfulness: 5,
      accuracy: 4,
      safety: 5
    };
    expect(QualityScoreSchema.safeParse(score).success).toBe(true);
  });
});

describe("edge cases", () => {
  test("does not redact dates as SSN", () => {
    const text = "Date: 2024-01-15 and timestamp 2023-12-31";
    const config: RedactionConfig = { redactSecrets: false, redactPii: true, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    // Dates should NOT be redacted
    expect(result).toContain("2024-01-15");
    expect(result).toContain("2023-12-31");
    expect(report.counts.ssn).toBeUndefined();
  });

  test("redacts actual SSN patterns", () => {
    const text = "SSN: 123-45-6789";
    const config: RedactionConfig = { redactSecrets: false, redactPii: true, redactPaths: false };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<SSN>");
    expect(result).not.toContain("123-45-6789");
  });

  test("handles empty transcript files", async () => {
    const { dir, filePath } = await writeTempTranscript([]);
    try {
      const config: RedactionConfig = { redactSecrets: true, redactPii: true, redactPaths: true };
      const result = await redactTranscript(filePath, config);
      expect(result.lines).toEqual([]);
      expect(result.report.totalRedactions).toBe(0);
      expect(result.report.skippedLines).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("handles transcript with only invalid JSON", async () => {
    const lines = ["not-json", "also-not-json", "{broken"];
    const { dir, filePath } = await writeTempTranscript(lines);
    try {
      const config: RedactionConfig = { redactSecrets: true, redactPii: true, redactPaths: true };
      const result = await redactTranscript(filePath, config);
      expect(result.lines).toEqual([]);
      expect(result.report.skippedLines).toBe(3);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("custom regex with invalid flags throws error", () => {
    expect(() => parseCustomRegex("/pattern/xyz")).toThrow("Invalid regex flags");
  });

  test("custom regex with valid flags works", () => {
    const regex = parseCustomRegex("/test/gi");
    expect(regex).not.toBeNull();
    expect(regex?.flags).toBe("gi");
  });

  test("custom regex errors are captured in report", () => {
    const config: RedactionConfig = {
      redactSecrets: true,
      redactPii: false,
      redactPaths: false,
      customRegex: ["/[invalid(/"]  // Broken regex
    };
    const report = createReport();
    const text = "some text";
    // Should not throw, but capture error
    const result = redactText(text, config, report);
    expect(result).toBe("some text");
    expect(report.customRegexErrors.length).toBeGreaterThan(0);
  });

  test("buildEnabledCategories includes correct categories", () => {
    const config: RedactionConfig = {
      redactSecrets: true,
      redactPii: false,
      redactPaths: true,
      entropyDetection: true,
      customRegex: ["test"]
    };
    const enabled = buildEnabledCategories(config);
    expect(enabled.has("secrets")).toBe(true);
    expect(enabled.has("pii")).toBe(false);
    expect(enabled.has("paths")).toBe(true);
    expect(enabled.has("entropy")).toBe(true);
    expect(enabled.has("custom")).toBe(true);
  });
});

describe("security", () => {
  test("entropy detection completes quickly on long strings", () => {
    // Test that we don't have ReDoS issues
    const longString = "a".repeat(10000);
    const config: RedactionConfig = {
      redactSecrets: false,
      redactPii: false,
      redactPaths: false,
      entropyDetection: true
    };
    const report = createReport();
    const start = Date.now();
    redactText(longString, config, report);
    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(1000); // Should be well under 1 second
  });

  test("custom regex completes quickly on long strings", () => {
    const config: RedactionConfig = {
      redactSecrets: false,
      redactPii: false,
      redactPaths: false,
      customRegex: ["/test/g"]
    };
    const report = createReport();
    const longString = "test ".repeat(10000);
    const start = Date.now();
    redactText(longString, config, report);
    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(1000);
  });
});

// =============================================================================
// Profile Behavior Tests - verify each profile does what it claims
// =============================================================================

describe("profile behavior", () => {
  const testInput = [
    "API key: sk-abcdefghijklmnopqrstuvwxyz",
    "Email: user@example.com",
    "Path: /Users/jane/projects"
  ].join("\n");

  test("minimal profile: only secrets redacted", () => {
    const profile = DEFAULT_PROFILES.find(p => p.id === "minimal")!;
    const report = createReport();
    const result = redactText(testInput, profile.config, report);

    expect(result).toContain("<OPENAI_KEY>");
    expect(result).toContain("user@example.com"); // PII kept
    expect(result).toContain("/Users/jane"); // Path kept
  });

  test("standard profile: secrets + PII, paths kept", () => {
    const profile = DEFAULT_PROFILES.find(p => p.id === "standard")!;
    const report = createReport();
    const result = redactText(testInput, profile.config, report);

    expect(result).toContain("<OPENAI_KEY>");
    expect(result).toContain("<EMAIL>");
    expect(result).toContain("/Users/jane"); // Path kept
  });

  test("strict profile: secrets + PII + paths", () => {
    const profile = DEFAULT_PROFILES.find(p => p.id === "strict")!;
    const report = createReport();
    const result = redactText(testInput, profile.config, report);

    expect(result).toContain("<OPENAI_KEY>");
    expect(result).toContain("<EMAIL>");
    expect(result).toContain("<USER>");
    expect(result).not.toContain("jane");
  });

  test("paranoid profile: all + entropy detection", () => {
    const profile = DEFAULT_PROFILES.find(p => p.id === "paranoid")!;
    const report = createReport();
    const inputWithEntropy = testInput + "\nToken: AbCdEfGhIjKlMnOpQrStUvWxYz";
    const result = redactText(inputWithEntropy, profile.config, report);

    expect(result).toContain("<OPENAI_KEY>");
    expect(result).toContain("<EMAIL>");
    expect(result).toContain("<USER>");
    expect(profile.config.entropyDetection).toBe(true);
  });
});

// =============================================================================
// Nested Object Redaction - verify redactValue handles complex structures
// =============================================================================

describe("nested object redaction", () => {
  const secretsConfig: RedactionConfig = {
    redactSecrets: true,
    redactPii: true,
    redactPaths: false
  };

  test("redacts strings in nested objects", () => {
    const report = createReport();
    const input = {
      level1: {
        level2: {
          apiKey: "sk-abcdefghijklmnopqrstuvwxyz"
        }
      }
    };
    const result = redactValue(input, secretsConfig, report) as typeof input;
    expect(result.level1.level2.apiKey).toContain("<OPENAI_KEY>");
  });

  test("redacts strings in arrays", () => {
    const report = createReport();
    const input = {
      emails: ["alice@example.com", "bob@example.com"]
    };
    const result = redactValue(input, secretsConfig, report) as typeof input;
    expect(result.emails[0]).toBe("<EMAIL>");
    expect(result.emails[1]).toBe("<EMAIL>");
  });

  test("redacts mixed nested structures", () => {
    const report = createReport();
    const input = {
      user: {
        contact: {
          email: "user@example.com",
          phones: ["555-123-4567"]
        }
      },
      config: {
        apiKeys: ["sk-abcdefghijklmnopqrstuvwxyz"]
      }
    };
    const result = redactValue(input, secretsConfig, report) as typeof input;
    expect(result.user.contact.email).toBe("<EMAIL>");
    expect(result.user.contact.phones[0]).toContain("<PHONE>");
    expect(result.config.apiKeys[0]).toContain("<OPENAI_KEY>");
  });

  test("preserves non-string values", () => {
    const report = createReport();
    const input = {
      count: 42,
      active: true,
      ratio: 3.14,
      empty: null
    };
    const result = redactValue(input, secretsConfig, report) as typeof input;
    expect(result.count).toBe(42);
    expect(result.active).toBe(true);
    expect(result.ratio).toBe(3.14);
    expect(result.empty).toBe(null);
  });
});

// =============================================================================
// Real-World Examples - executable documentation for common scenarios
// =============================================================================

describe("real-world examples", () => {
  test("redacts a typical .env file content", () => {
    // Build Stripe key dynamically to avoid GitHub secret scanning
    const stripeKey = `${"sk_live"}_${"FakeTestKeyForUnitTestsX"}`;
    const envContent = `
      DATABASE_URL=postgres://admin:secretpass@db.example.com:5432/prod
      OPENAI_API_KEY=sk-abcdefghijklmnopqrstuvwxyz
      STRIPE_SECRET_KEY=${stripeKey}
      ADMIN_EMAIL=admin@company.com
    `;
    const config: RedactionConfig = { redactSecrets: true, redactPii: true, redactPaths: false };
    const report = createReport();
    const result = redactText(envContent, config, report);

    expect(result).toContain("<DATABASE_URL>");
    expect(result).toContain("<OPENAI_KEY>");
    expect(result).toContain("<STRIPE_KEY>");
    expect(result).toContain("<EMAIL>");
    expect(result).not.toContain("secretpass");
    expect(result).not.toContain("admin@company.com");
  });

  test("redacts typical Claude Code transcript entry", () => {
    const entry = {
      type: "assistant",
      role: "assistant",
      content: [
        { type: "text", text: "I'll use your API key sk-abcdefghijklmnopqrstuvwxyz to make the request." },
        { type: "tool_use", name: "bash", input: { command: "curl -H 'Authorization: Bearer sk-abcdefghijklmnopqrstuvwxyz'" } }
      ],
      cwd: "/Users/developer/myproject"
    };
    const config: RedactionConfig = { redactSecrets: true, redactPii: false, redactPaths: true };
    const report = createReport();
    const result = redactValue(entry, config, report) as typeof entry;

    expect(JSON.stringify(result)).toContain("<OPENAI_KEY>");
    expect(JSON.stringify(result)).toContain("<USER>");
    expect(JSON.stringify(result)).not.toContain("developer");
  });

  test("handles multi-line log output with mixed secrets", () => {
    const logOutput = `
      2024-01-15 10:30:00 INFO: Starting server...
      2024-01-15 10:30:01 DEBUG: Connecting to redis://cache:password123@redis.example.com:6379
      2024-01-15 10:30:02 INFO: JWT issued: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U
      2024-01-15 10:30:03 WARN: User john@company.com failed login from 192.168.1.100
    `;
    const config: RedactionConfig = { redactSecrets: true, redactPii: true, redactPaths: false };
    const report = createReport();
    const result = redactText(logOutput, config, report);

    expect(result).toContain("<DATABASE_URL>");
    expect(result).toContain("<JWT_TOKEN>");
    expect(result).toContain("<EMAIL>");
    expect(result).toContain("<IP_ADDRESS>");
    // Dates should be preserved
    expect(result).toContain("2024-01-15");
  });

  test("redacts credentials in shell command history", () => {
    const commands = `
      $ export AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE
      $ mysql -u admin -psecret123 mydb
      $ git clone https://oauth2:ghp_abcdefghijklmnopqrstuvwxyz123456@github.com/user/repo.git
    `;
    const config: RedactionConfig = { redactSecrets: true, redactPii: false, redactPaths: false };
    const report = createReport();
    const result = redactText(commands, config, report);

    expect(result).toContain("<AWS_ACCESS_KEY>");
    expect(result).toContain("<GITHUB_TOKEN>");
    expect(result).not.toContain("AKIAIOSFODNN7EXAMPLE");
  });
});
