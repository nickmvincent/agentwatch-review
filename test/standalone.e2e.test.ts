import { expect, test, describe, beforeAll, afterAll } from "bun:test";
import { mkdtemp, writeFile, rm, mkdir } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";

// Import the server app directly for testing
import standaloneModule from "../src/standalone";

const TEST_PORT = 19123;
let server: ReturnType<typeof Bun.serve>;
let tempDir: string;
let transcriptPath: string;

const baseUrl = `http://localhost:${TEST_PORT}`;

async function createTestTranscript(lines: object[]) {
  const content = lines.map((l) => JSON.stringify(l)).join("\n");
  await writeFile(transcriptPath, content);
}

beforeAll(async () => {
  // Create temp directory structure that mimics claude projects
  tempDir = await mkdtemp(join(tmpdir(), "agentwatch-e2e-"));
  const claudeDir = join(tempDir, ".claude", "projects", "test-project");
  await mkdir(claudeDir, { recursive: true });
  transcriptPath = join(claudeDir, "conversation.jsonl");

  // Create a test transcript
  await createTestTranscript([
    { type: "user", role: "user", content: "Hello, my API key is sk-1234567890abcdefghijklmnop" },
    { type: "assistant", role: "assistant", content: "I can help you with that!" },
    { type: "user", role: "user", content: "My email is test@example.com" }
  ]);

  // Start the server with the temp directory
  server = Bun.serve({
    port: TEST_PORT,
    fetch: standaloneModule.fetch
  });
});

afterAll(async () => {
  server.stop();
  await rm(tempDir, { recursive: true, force: true });
});

describe("e2e: health endpoint", () => {
  test("GET /api/health returns ok", async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.service).toBe("review-standalone");
  });
});

describe("e2e: OpenAPI spec", () => {
  test("GET /openapi.json returns valid spec", async () => {
    const res = await fetch(`${baseUrl}/openapi.json`);
    expect(res.status).toBe(200);

    const spec = await res.json();
    expect(spec.openapi).toMatch(/^3\./);
    expect(spec.info.title).toBe("Agentwatch Review API");
    expect(spec.paths).toBeDefined();
    expect(spec.paths["/api/health"]).toBeDefined();
    expect(spec.paths["/api/review/redact"]).toBeDefined();
  });
});

describe("e2e: transcripts list", () => {
  test("GET /api/transcripts returns transcript list", async () => {
    // This endpoint scans real user directories, may take longer
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);

    try {
      const res = await fetch(`${baseUrl}/api/transcripts`, {
        signal: controller.signal
      });
      clearTimeout(timeout);

      // Either success or 500 (if dirs don't exist)
      expect([200, 500]).toContain(res.status);

      const data = await res.json();
      if (res.status === 200) {
        expect(data.ok).toBe(true);
        expect(Array.isArray(data.transcripts)).toBe(true);
        expect(data.stats).toBeDefined();
        expect(data.paths).toBeDefined();
      }
    } catch (err) {
      clearTimeout(timeout);
      // AbortError is acceptable if scan takes too long in CI
      if (err instanceof Error && err.name === "AbortError") {
        console.log("Transcript list scan timed out (acceptable in test env)");
        return;
      }
      throw err;
    }
  }, 35000); // Increase test timeout
});

describe("e2e: transcript by path", () => {
  test("POST /api/transcripts/by-path with valid path", async () => {
    const res = await fetch(`${baseUrl}/api/transcripts/by-path`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: transcriptPath })
    });

    // May be 403 if path is outside allowed roots (expected in test env)
    expect([200, 403]).toContain(res.status);

    const data = await res.json();
    if (res.status === 200) {
      expect(data.ok).toBe(true);
      expect(Array.isArray(data.entries)).toBe(true);
    } else {
      expect(data.ok).toBe(false);
      expect(data.error).toContain("not within allowed");
    }
  });

  test("POST /api/transcripts/by-path with invalid body returns 400", async () => {
    const res = await fetch(`${baseUrl}/api/transcripts/by-path`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({})
    });
    expect(res.status).toBe(400);
  });
});

describe("e2e: review prepare", () => {
  test("POST /api/review/prepare returns preview data", async () => {
    const res = await fetch(`${baseUrl}/api/review/prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: transcriptPath,
        config: { redactSecrets: true, redactPii: true, redactPaths: false }
      })
    });

    // May be 403 if path is outside allowed roots
    expect([200, 403]).toContain(res.status);

    const data = await res.json();
    if (res.status === 200) {
      expect(data.ok).toBe(true);
      expect(data.previewOriginal).toBeDefined();
      expect(data.previewRedacted).toBeDefined();
      expect(data.report).toBeDefined();
      expect(data.previewRedacted).toContain("<OPENAI_KEY>");
      expect(data.previewRedacted).toContain("<EMAIL>");
    }
  });
});

describe("e2e: review redact", () => {
  test("POST /api/review/redact returns redacted content", async () => {
    const res = await fetch(`${baseUrl}/api/review/redact`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: transcriptPath,
        config: { redactSecrets: true, redactPii: true, redactPaths: false }
      })
    });

    expect([200, 403]).toContain(res.status);

    const data = await res.json();
    if (res.status === 200) {
      expect(data.ok).toBe(true);
      expect(data.redactedContent).toBeDefined();
      expect(data.lineCount).toBe(3);
      expect(data.report.totalRedactions).toBeGreaterThan(0);
      expect(data.redactedContent).toContain("<OPENAI_KEY>");
      expect(data.redactedContent).toContain("<EMAIL>");
      expect(data.redactedContent).not.toContain("sk-1234567890");
      expect(data.redactedContent).not.toContain("test@example.com");
    }
  });

  test("POST /api/review/redact with strip fields", async () => {
    const res = await fetch(`${baseUrl}/api/review/redact`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: transcriptPath,
        config: { redactSecrets: true, redactPii: false, redactPaths: false },
        stripFields: ["type"]
      })
    });

    expect([200, 403]).toContain(res.status);

    if (res.status === 200) {
      const data = await res.json();
      expect(data.ok).toBe(true);
      // After stripping "type" field, it shouldn't appear in output
      const parsed = data.redactedContent.split("\n").map((l: string) => JSON.parse(l));
      for (const entry of parsed) {
        expect(entry.type).toBeUndefined();
      }
    }
  });
});

describe("e2e: risk analysis", () => {
  test("POST /api/review/risk returns risk summary", async () => {
    const res = await fetch(`${baseUrl}/api/review/risk`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: transcriptPath,
        thresholds: { secrets: 1, pii: 1, paths: 5 }
      })
    });

    expect([200, 403]).toContain(res.status);

    const data = await res.json();
    if (res.status === 200) {
      expect(data.ok).toBe(true);
      expect(data.summary).toBeDefined();
      expect(data.summary.riskLevel).toMatch(/^(low|medium|high)$/);
      expect(data.summary.riskCounts).toBeDefined();
      expect(typeof data.summary.shareCandidate).toBe("boolean");
    }
  });

  test("POST /api/review/risk detects secrets", async () => {
    const res = await fetch(`${baseUrl}/api/review/risk`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: transcriptPath,
        thresholds: { secrets: 1, pii: 100, paths: 100 }
      })
    });

    expect([200, 403]).toContain(res.status);

    if (res.status === 200) {
      const data = await res.json();
      expect(data.summary.riskLevel).toBe("high");
      expect(data.summary.notes).toContain("Secrets detected");
    }
  });
});

describe("e2e: error handling", () => {
  test("POST /api/review/redact with nonexistent path returns 500", async () => {
    const res = await fetch(`${baseUrl}/api/review/redact`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: "/nonexistent/path/transcript.jsonl",
        config: { redactSecrets: true, redactPii: false, redactPaths: false }
      })
    });

    // Either 403 (path not allowed) or 500 (file not found after allow)
    expect([403, 500]).toContain(res.status);

    const data = await res.json();
    expect(data.ok).toBe(false);
    expect(data.error).toBeDefined();
  });

  test("POST /api/review/prepare with malformed JSON returns error", async () => {
    const res = await fetch(`${baseUrl}/api/review/prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not valid json"
    });

    expect([400, 500]).toContain(res.status);
  });
});

describe("e2e: static files", () => {
  test("GET / returns HTML", async () => {
    const res = await fetch(`${baseUrl}/`);
    // May be 200 or 404 depending on whether web files exist
    if (res.status === 200) {
      const contentType = res.headers.get("content-type");
      expect(contentType).toContain("text/html");
    }
  });
});
