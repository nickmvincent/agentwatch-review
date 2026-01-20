import { expect, test, describe } from "bun:test";
import { mkdtemp, writeFile, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import {
  redactText,
  redactTranscript,
  prepareTranscript,
  calculateEntropy,
  parseCustomRegex,
  buildEnabledCategories,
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

  test("redacts Unix user paths", () => {
    const text = "File is at /Users/johndoe/Documents/secret.txt";
    const config: RedactionConfig = { redactSecrets: false, redactPii: false, redactPaths: true };
    const report = createReport();
    const result = redactText(text, config, report);
    expect(result).toContain("<USER>");
    expect(result).not.toContain("johndoe");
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
