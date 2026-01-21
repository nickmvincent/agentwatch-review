/**
 * Playwright E2E tests for the web UI.
 *
 * These tests verify that the web UI loads correctly with the standalone server,
 * including stylesheets, JavaScript, and API connectivity.
 *
 * Run with: bunx playwright test
 */

import { test, expect } from "@playwright/test";

test.describe("Web UI", () => {
  test("page loads without errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => {
      errors.push(error.message);
    });

    await page.goto("/");

    // Page should load
    await expect(page).toHaveTitle(/Agentwatch/);

    // No JavaScript errors
    expect(errors).toEqual([]);
  });

  test("stylesheets load correctly", async ({ page }) => {
    await page.goto("/");

    // Check that CSS is applied by verifying computed styles
    const appShell = page.locator(".app-shell");
    await expect(appShell).toBeVisible();

    // Verify the header exists and has styling
    const header = page.locator(".app-shell-header");
    await expect(header).toBeVisible();
  });
});

test.describe("API Endpoints", () => {
  // Use request context directly instead of page.request to avoid page state issues
  test("health check", async ({ request }) => {
    const response = await request.get("/api/health");
    expect(response.ok()).toBe(true);

    const data = await response.json();
    expect(data.ok).toBe(true);
    expect(data.service).toBe("review-standalone");
  });

  test("ui-config returns standalone mode", async ({ request }) => {
    const response = await request.get("/api/ui-config");
    expect(response.ok()).toBe(true);

    const data = await response.json();
    expect(data.ok).toBe(true);
    expect(data.mode).toBe("standalone");
  });

  test("settings API works", async ({ request }) => {
    // GET settings
    const getResponse = await request.get("/api/settings");
    expect(getResponse.ok()).toBe(true);

    const settings = await getResponse.json();
    expect(settings.ok).toBe(true);
    expect(settings.settings).toBeDefined();
    expect(settings.settings.defaultProfile).toBe("standard");
  });

  // NOTE: Transcripts endpoint is skipped because it can take 30+ seconds
  // depending on the size of ~/.claude/projects
  // Verified manually with: curl -s http://localhost:8800/api/transcripts | jq .ok
  test.skip("transcripts list loads", async ({ request }) => {
    const response = await request.get("/api/transcripts", { timeout: 60000 });
    expect(response.ok()).toBe(true);

    const data = await response.json();
    expect(data.ok).toBe(true);
    expect(Array.isArray(data.transcripts)).toBe(true);
  });
});

test.describe("Reviews API", () => {
  test("can create and retrieve a review", async ({ request }) => {
    const testId = `test-${Date.now()}`;

    // GET creates a new review if it doesn't exist
    const getResponse = await request.get(`/api/reviews/${testId}`);
    expect(getResponse.ok()).toBe(true);

    const review = await getResponse.json();
    expect(review.ok).toBe(true);
    expect(review.review.transcriptId).toBe(testId);
    expect(review.review.verdict).toBe("unreviewed");
  });

  test("can update a review", async ({ request }) => {
    const testId = `test-update-${Date.now()}`;

    // Create review
    await request.get(`/api/reviews/${testId}`);

    // Update it
    const updateResponse = await request.put(`/api/reviews/${testId}`, {
      data: {
        verdict: "approved",
        tags: ["good", "helpful"],
        notes: "Test notes"
      }
    });

    expect(updateResponse.ok()).toBe(true);

    const updated = await updateResponse.json();
    expect(updated.review.verdict).toBe("approved");
    expect(updated.review.tags).toContain("good");
    expect(updated.review.notes).toBe("Test notes");
  });

  test("can set quality score", async ({ request }) => {
    const testId = `test-quality-${Date.now()}`;

    // Create review
    await request.get(`/api/reviews/${testId}`);

    // Set quality score
    const response = await request.put(`/api/reviews/${testId}/quality`, {
      data: {
        overall: 4,
        helpfulness: 5,
        accuracy: 4,
        safety: 5
      }
    });

    expect(response.ok()).toBe(true);

    const result = await response.json();
    expect(result.review.qualityScore.overall).toBe(4);
    expect(result.review.qualityScore.helpfulness).toBe(5);
  });

  test("can add message comments", async ({ request }) => {
    const testId = `test-comments-${Date.now()}`;

    // Create review
    await request.get(`/api/reviews/${testId}`);

    // Add a message comment
    const response = await request.post(
      `/api/reviews/${testId}/commentary/message`,
      {
        data: {
          entryId: "entry-0",
          comment: "Great response!",
          category: "positive"
        }
      }
    );

    expect(response.ok()).toBe(true);

    const result = await response.json();
    expect(result.review.commentary.messageComments).toHaveLength(1);
    expect(result.review.commentary.messageComments[0].comment).toBe(
      "Great response!"
    );
  });
});

test.describe("Redaction API", () => {
  test("prepare endpoint rejects invalid path", async ({ request }) => {
    const response = await request.post("/api/review/prepare", {
      data: {
        path: "nonexistent.jsonl",
        config: {
          redactSecrets: true,
          redactPii: true,
          redactPaths: true
        }
      }
    });

    // Should fail gracefully with 403 (path not allowed)
    expect(response.status()).toBe(403);
  });

  test("risk endpoint rejects invalid path", async ({ request }) => {
    const response = await request.post("/api/review/risk", {
      data: {
        path: "nonexistent.jsonl",
        thresholds: { secrets: 1, pii: 3, paths: 5 }
      }
    });

    // Should fail gracefully with 403 (path not allowed)
    expect(response.status()).toBe(403);
  });
});

test.describe("Static Files", () => {
  test("CSS files are served with correct content-type", async ({ request }) => {
    const response = await request.get("/shared.css");
    expect(response.ok()).toBe(true);
    expect(response.headers()["content-type"]).toContain("text/css");

    const content = await response.text();
    expect(content.length).toBeGreaterThan(0);
  });

  test("JavaScript files load", async ({ request }) => {
    const response = await request.get("/review-app.js");
    expect(response.ok()).toBe(true);

    const content = await response.text();
    expect(content.length).toBeGreaterThan(0);
  });

  test("lib modules are accessible", async ({ request }) => {
    const response = await request.get("/lib/api.js");
    expect(response.ok()).toBe(true);
  });
});

test.describe("OpenAPI", () => {
  test("OpenAPI spec is available", async ({ request }) => {
    const response = await request.get("/openapi.json");
    expect(response.ok()).toBe(true);

    const spec = await response.json();
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.info.title).toBe("Agentwatch Review API");
    expect(spec.paths).toBeDefined();
  });
});
