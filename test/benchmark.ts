#!/usr/bin/env bun
/**
 * Performance benchmarks for large transcript processing
 *
 * Usage:
 *   bun run test/benchmark.ts
 *   bun run test/benchmark.ts --lines 50000
 */

import { mkdtemp, writeFile, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { parseArgs } from "util";

import {
  redactText,
  redactTranscript,
  prepareTranscript,
  buildRiskCounts,
  calculateEntropy,
  type RedactionConfig,
  type RedactionReport
} from "../src";

// Parse CLI args
const { values: args } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    lines: { type: "string", default: "10000" },
    iterations: { type: "string", default: "3" }
  }
});

const LINE_COUNT = parseInt(args.lines ?? "10000", 10);
const ITERATIONS = parseInt(args.iterations ?? "3", 10);

// Generate test data with various sensitive patterns
function generateTestLine(index: number): object {
  const patterns = [
    { role: "user", content: `Request ${index}: Please check my API key sk-${randomString(32)}` },
    { role: "assistant", content: `Response ${index}: I found the file at /Users/testuser/projects/app/src/index.ts` },
    { role: "user", content: `Email me at user${index}@example.com about the project` },
    { role: "assistant", content: `The token ghp_${randomString(36)} has been revoked` },
    { role: "user", content: `Database URL: postgres://user:pass@localhost:5432/db${index}` },
    { role: "assistant", content: `Here's a JWT: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${randomString(20)}.${randomString(20)}` },
    { role: "user", content: `My phone is 555-${String(index).padStart(3, "0")}-${String(index * 2).padStart(4, "0")}` },
    { role: "assistant", content: `Processing request for path C:\\Users\\TestUser\\Documents\\file${index}.txt` },
    { role: "user", content: `AWS key: AKIA${randomString(16).toUpperCase()}` },
    { role: "assistant", content: `Regular message ${index} without sensitive data for baseline comparison` }
  ];
  return patterns[index % patterns.length];
}

function randomString(length: number): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from({ length }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
}

async function createLargeTranscript(lineCount: number): Promise<{ path: string; dir: string; sizeBytes: number }> {
  const dir = await mkdtemp(join(tmpdir(), "agentwatch-bench-"));
  const path = join(dir, "large-transcript.jsonl");

  const lines: string[] = [];
  for (let i = 0; i < lineCount; i++) {
    lines.push(JSON.stringify(generateTestLine(i)));
  }
  const content = lines.join("\n");
  await writeFile(path, content);

  return { path, dir, sizeBytes: Buffer.byteLength(content) };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatMs(ms: number): string {
  if (ms < 1000) return `${ms.toFixed(1)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

async function benchmark<T>(name: string, fn: () => Promise<T>, iterations: number): Promise<{ result: T; avgMs: number; minMs: number; maxMs: number }> {
  const times: number[] = [];
  let result: T = undefined as T;

  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    result = await fn();
    times.push(performance.now() - start);
  }

  const avgMs = times.reduce((a, b) => a + b, 0) / times.length;
  const minMs = Math.min(...times);
  const maxMs = Math.max(...times);

  return { result, avgMs, minMs, maxMs };
}

function benchmarkSync<T>(name: string, fn: () => T, iterations: number): { result: T; avgMs: number; minMs: number; maxMs: number } {
  const times: number[] = [];
  let result: T = undefined as T;

  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    result = fn();
    times.push(performance.now() - start);
  }

  const avgMs = times.reduce((a, b) => a + b, 0) / times.length;
  const minMs = Math.min(...times);
  const maxMs = Math.max(...times);

  return { result, avgMs, minMs, maxMs };
}

async function runBenchmarks() {
  console.log(`
╔══════════════════════════════════════════════════════════════════╗
║              Agentwatch Review Benchmarks                        ║
╚══════════════════════════════════════════════════════════════════╝

Configuration:
  Lines:      ${LINE_COUNT.toLocaleString()}
  Iterations: ${ITERATIONS}
`);

  // Create test transcript
  console.log("Creating test transcript...");
  const { path, dir, sizeBytes } = await createLargeTranscript(LINE_COUNT);
  console.log(`  Size: ${formatBytes(sizeBytes)} (${LINE_COUNT.toLocaleString()} lines)\n`);

  const config: RedactionConfig = {
    redactSecrets: true,
    redactPii: true,
    redactPaths: true
  };

  const configWithEntropy: RedactionConfig = {
    ...config,
    entropyDetection: true,
    entropyThreshold: 4.0
  };

  const results: Array<{ name: string; avgMs: number; minMs: number; maxMs: number; throughput: string }> = [];

  try {
    // Benchmark 1: Full transcript redaction
    console.log("Running: Full transcript redaction...");
    const redactResult = await benchmark(
      "redactTranscript",
      () => redactTranscript(path, config),
      ITERATIONS
    );
    results.push({
      name: "redactTranscript (secrets+pii+paths)",
      avgMs: redactResult.avgMs,
      minMs: redactResult.minMs,
      maxMs: redactResult.maxMs,
      throughput: `${((sizeBytes / (1024 * 1024)) / (redactResult.avgMs / 1000)).toFixed(2)} MB/s`
    });
    console.log(`  Redactions: ${redactResult.result.report.totalRedactions.toLocaleString()}`);

    // Benchmark 2: Full transcript redaction with entropy
    console.log("Running: Redaction with entropy detection...");
    const entropyResult = await benchmark(
      "redactTranscript+entropy",
      () => redactTranscript(path, configWithEntropy),
      ITERATIONS
    );
    results.push({
      name: "redactTranscript (with entropy)",
      avgMs: entropyResult.avgMs,
      minMs: entropyResult.minMs,
      maxMs: entropyResult.maxMs,
      throughput: `${((sizeBytes / (1024 * 1024)) / (entropyResult.avgMs / 1000)).toFixed(2)} MB/s`
    });

    // Benchmark 3: Prepare transcript (includes preview generation)
    console.log("Running: Prepare transcript...");
    const prepareResult = await benchmark(
      "prepareTranscript",
      () => prepareTranscript(path, config, [], 100, 20000, 100000),
      ITERATIONS
    );
    results.push({
      name: "prepareTranscript",
      avgMs: prepareResult.avgMs,
      minMs: prepareResult.minMs,
      maxMs: prepareResult.maxMs,
      throughput: `${((sizeBytes / (1024 * 1024)) / (prepareResult.avgMs / 1000)).toFixed(2)} MB/s`
    });

    // Benchmark 4: Risk counting only
    console.log("Running: Risk analysis...");
    const sampleText = Array.from({ length: 1000 }, (_, i) =>
      JSON.stringify(generateTestLine(i))
    ).join("\n");
    const riskResult = benchmarkSync(
      "buildRiskCounts",
      () => buildRiskCounts(sampleText),
      ITERATIONS * 10
    );
    results.push({
      name: "buildRiskCounts (1000 lines)",
      avgMs: riskResult.avgMs,
      minMs: riskResult.minMs,
      maxMs: riskResult.maxMs,
      throughput: `${(1000 / (riskResult.avgMs / 1000)).toFixed(0)} lines/s`
    });

    // Benchmark 5: Entropy calculation
    console.log("Running: Entropy calculation...");
    const testStrings = Array.from({ length: 10000 }, () => randomString(40));
    const entropyCalcResult = benchmarkSync(
      "calculateEntropy",
      () => testStrings.forEach((s) => calculateEntropy(s)),
      ITERATIONS
    );
    results.push({
      name: "calculateEntropy (10k strings)",
      avgMs: entropyCalcResult.avgMs,
      minMs: entropyCalcResult.minMs,
      maxMs: entropyCalcResult.maxMs,
      throughput: `${(10000 / (entropyCalcResult.avgMs / 1000)).toFixed(0)} calcs/s`
    });

    // Benchmark 6: Single text redaction
    console.log("Running: Single text redaction...");
    const singleLine = JSON.stringify(generateTestLine(0));
    const report: RedactionReport = {
      totalRedactions: 0,
      counts: {},
      enabledCategories: [],
      skippedLines: 0,
      residueWarnings: [],
      customRegexErrors: []
    };
    const singleResult = benchmarkSync(
      "redactText",
      () => {
        report.totalRedactions = 0;
        report.counts = {};
        return redactText(singleLine, config, report);
      },
      ITERATIONS * 100
    );
    results.push({
      name: "redactText (single line)",
      avgMs: singleResult.avgMs,
      minMs: singleResult.minMs,
      maxMs: singleResult.maxMs,
      throughput: `${(1 / (singleResult.avgMs / 1000)).toFixed(0)} lines/s`
    });

    // Print results table
    console.log(`
╔══════════════════════════════════════════════════════════════════════════════╗
║                              BENCHMARK RESULTS                               ║
╠══════════════════════════════════════════════════════════════════════════════╣`);

    const nameWidth = 35;
    const avgWidth = 12;
    const rangeWidth = 20;
    const throughputWidth = 15;

    console.log(`║ ${"Benchmark".padEnd(nameWidth)} │ ${"Avg".padEnd(avgWidth)} │ ${"Min-Max".padEnd(rangeWidth)} │ ${"Throughput".padEnd(throughputWidth)} ║`);
    console.log(`╠${"═".repeat(nameWidth + 2)}╪${"═".repeat(avgWidth + 2)}╪${"═".repeat(rangeWidth + 2)}╪${"═".repeat(throughputWidth + 2)}╣`);

    for (const r of results) {
      const name = r.name.slice(0, nameWidth).padEnd(nameWidth);
      const avg = formatMs(r.avgMs).padEnd(avgWidth);
      const range = `${formatMs(r.minMs)}-${formatMs(r.maxMs)}`.padEnd(rangeWidth);
      const throughput = r.throughput.padEnd(throughputWidth);
      console.log(`║ ${name} │ ${avg} │ ${range} │ ${throughput} ║`);
    }

    console.log(`╚${"═".repeat(nameWidth + 2)}╧${"═".repeat(avgWidth + 2)}╧${"═".repeat(rangeWidth + 2)}╧${"═".repeat(throughputWidth + 2)}╝`);

    // Memory usage
    const memUsage = process.memoryUsage();
    console.log(`
Memory Usage:
  Heap Used:  ${formatBytes(memUsage.heapUsed)}
  Heap Total: ${formatBytes(memUsage.heapTotal)}
  RSS:        ${formatBytes(memUsage.rss)}
`);

  } finally {
    // Cleanup
    await rm(dir, { recursive: true, force: true });
  }
}

runBenchmarks().catch(console.error);
