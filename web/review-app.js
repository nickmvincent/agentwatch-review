import { proxyRequest, safeJsonParse, formatTime } from "./lib/api.js";
import { parseJsonLines, prepareSession } from "./lib/review-prep.js";
import {
  renderMetaGrid,
  renderTable,
  setStatus as setStatusBase,
  formatBytes,
  escapeHtml,
  createAutoRefresh
} from "./lib/ui.js";
import { getUiConfig, getServiceBase } from "./lib/ui-config.js";
import {
  renderConversation,
  parseJsonLines as parseConversationLines,
  getConversationStats
} from "./lib/conversation-renderer.js";
import {
  renderSideBySideDiff,
  getDiffStats,
  renderDiffStats
} from "./lib/diff-renderer.js";
import {
  renderFieldTree,
  buildFieldTree,
  flattenTree,
  selectByCategory,
  clearSelection,
  getFieldsToStrip,
  renderFieldControls
} from "./lib/field-tree.js";
import {
  renderQualityScorePanel,
  getEmptyQualityScore
} from "./lib/quality-score.js";
import {
  renderCommentaryPanel,
  attachMessageCommentHandlers,
  getEmptyCommentary
} from "./lib/message-commentary.js";
import {
  renderShareChecklistPanel,
  isChecklistComplete,
  getEmptyChecklist
} from "./lib/share-checklist.js";
import {
  renderLlmAnalysisPanel,
  isLlmConfigured,
  getEmptyAnalysis
} from "./lib/llm-analysis.js";

// Element references - sidebar
const reviewSearchEl = document.getElementById("review-search");
const reviewAgentEl = document.getElementById("review-agent");
const reviewVerdictFilterEl = document.getElementById("review-verdict-filter");
const reviewFilterShareEl = document.getElementById("review-filter-share");
const reviewFilterQuarantineEl = document.getElementById(
  "review-filter-quarantine"
);
const reviewRefreshEl = document.getElementById("review-refresh");
const reviewAutoEl = document.getElementById("review-auto");
const reviewStatusEl = document.getElementById("review-status");
const reviewCountEl = document.getElementById("review-count");
const reviewTranscriptListEl = document.getElementById(
  "review-transcript-list"
);
const reviewExamplesListEl = document.getElementById("review-examples-list");

// Element references - scan banner
const reviewScanBannerEl = document.getElementById("review-scan-banner");
const reviewScanCountsEl = document.getElementById("review-scan-counts");

// Element references - content search
const reviewContentSearchEl = document.getElementById("review-content-search");
const reviewSearchResultsEl = document.getElementById("review-search-results");

// Element references - preview
const reviewPreviewContainerEl = document.getElementById(
  "review-preview-container"
);
const reviewPreviewEmptyEl = document.getElementById("review-preview-empty");
const reviewPreviewChatEl = document.getElementById("review-preview-chat");
const reviewPreviewNiceEl = document.getElementById("review-preview-nice");
const reviewPreviewRawEl = document.getElementById("review-preview-raw");
const reviewPreviewDiffEl = document.getElementById("review-preview-diff");
const reviewRedactionPillsEl = document.getElementById(
  "review-redaction-pills"
);
const reviewRedactionWarningsEl = document.getElementById(
  "review-redaction-warnings"
);

// Element references - settings
const reviewFieldSearchEl = document.getElementById("review-field-search");
const reviewFieldListEl = document.getElementById("review-field-list");
const reviewFieldCountEl = document.getElementById("review-field-count");
const reviewFieldSelectAllEl = document.getElementById(
  "review-field-select-all"
);
const reviewFieldClearEl = document.getElementById("review-field-clear");
const reviewCustomRegexEl = document.getElementById("review-custom-regex");
const redactSecretsEl = document.getElementById("redact-secrets");
const redactPiiEl = document.getElementById("redact-pii");
const redactPathsEl = document.getElementById("redact-paths");
const redactCodeBlocksEl = document.getElementById("redact-code-blocks");
const redactEntropyEl = document.getElementById("redact-entropy");

// Element references - annotation
const reviewMetaEl = document.getElementById("review-meta");
const reviewVerdictEl = document.getElementById("review-verdict");
const reviewTagsEl = document.getElementById("review-tags");
const reviewShareApprovedEl = document.getElementById("review-share-approved");
const reviewQuarantineEl = document.getElementById("review-quarantine");
const reviewNotesEl = document.getElementById("review-notes");
const reviewSaveEl = document.getElementById("review-save");
const reviewSaveStatusEl = document.getElementById("review-save-status");

// Element references - export
const shareFormatEl = document.getElementById("share-format");
const shareIncludeAnnotationEl = document.getElementById(
  "share-include-annotation"
);
const shareCreateEl = document.getElementById("share-create");
const shareStatusEl = document.getElementById("share-status");
const sharePathEl = document.getElementById("share-path");

// Element references - ZIP mode
const reviewZipPanelEl = document.getElementById("review-zip-panel");
const reviewZipFileEl = document.getElementById("review-zip-file");
const reviewZipStatusEl = document.getElementById("review-zip-status");
const reviewZipSourceEl = document.getElementById("review-zip-source");
const reviewAnnotationPanelEl = document.getElementById(
  "review-annotation-panel"
);
const reviewSharePanelEl = document.getElementById("review-share-panel");

// Element references - enrichment panels
const qualityScoreContentEl = document.getElementById("quality-score-content");
const commentaryContentEl = document.getElementById("commentary-content");
const llmAnalysisContentEl = document.getElementById("llm-analysis-content");
const shareChecklistContentEl = document.getElementById(
  "share-checklist-content"
);

// Legacy table (hidden but kept for compatibility)
const reviewTableEl = document.getElementById("review-table");

const MODE = document.body?.dataset?.mode ?? "server";
const IS_STATIC_MODE = MODE === "static" || MODE === "zip";
const IS_STANDALONE_MODE = MODE === "standalone";

// In static mode, skip server config and use empty defaults
// In standalone mode, API is on same origin
const uiConfig = IS_STATIC_MODE || IS_STANDALONE_MODE ? {} : await getUiConfig();
const REVIEW_BASE = IS_STATIC_MODE ? "" : IS_STANDALONE_MODE ? "" : getServiceBase(uiConfig, "review");
const PREVIEW_LINES = 120;
const PREVIEW_CHARS = 4000;

// Client-side export helpers for static mode
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function exportEntriesAsJsonl(entries) {
  const lines = entries.map((e) => JSON.stringify(e)).join("\n");
  return new Blob([lines], { type: "application/x-jsonl" });
}

function exportEntriesAsMarkdown(entries, name = "transcript") {
  const lines = [`# ${name}\n`];
  for (const entry of entries) {
    const role = entry.role || entry.message?.role || entry.type || "unknown";
    const content = extractEntryContent(entry);
    lines.push(`## ${role}\n\n${content}\n`);
  }
  return new Blob([lines.join("\n")], { type: "text/markdown" });
}

function exportEntriesAsBundle(entries, annotation = null) {
  const bundle = {
    version: "1.0",
    exportedAt: new Date().toISOString(),
    entries,
    annotation
  };
  return new Blob([JSON.stringify(bundle, null, 2)], {
    type: "application/json"
  });
}

// State
let transcripts = [];
let selectedId = null;
let previewTimer = null;
let previewFormat = "chat"; // chat, nice, raw
let previewModeType = "diff"; // original, diff, redacted
let previewRequestId = 0;
let currentPreview = null;
let fieldsTouched = false;
let fieldList = [];
let selectedFields = new Set();
let contentSearchTimer = null;
let selectedExampleId = null;

// Enrichment state
let enrichmentSettings = null;
let currentQualityScore = null;
let currentCommentary = null;
let currentLlmAnalysis = null;
let currentChecklist = null;

// Tutorial example definitions
const TUTORIAL_EXAMPLES = [
  {
    id: "secrets-demo",
    name: "API Keys & Secrets",
    file: "/examples/secrets-demo.jsonl"
  },
  {
    id: "pii-demo",
    name: "Personal Information",
    file: "/examples/pii-demo.jsonl"
  },
  { id: "paths-demo", name: "File Paths", file: "/examples/paths-demo.jsonl" },
  {
    id: "realistic-session",
    name: "Realistic Session",
    file: "/examples/realistic-session.jsonl"
  },
  { id: "edge-cases", name: "Edge Cases", file: "/examples/edge-cases.jsonl" }
];

// Sensitive pattern definitions for scanning
const SENSITIVE_PATTERNS = [
  {
    name: "Email",
    pattern: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi
  },
  {
    name: "Phone",
    pattern: /(?:\+?1[-.\s]?)?\(?[0-9]{3}\)?[-.\s]?[0-9]{3}[-.\s]?[0-9]{4}/g
  },
  { name: "SSN", pattern: /\b\d{3}[-\s]?\d{2}[-\s]?\d{4}\b/g },
  { name: "Credit Card", pattern: /\b(?:\d{4}[-\s]?){3}\d{4}\b/g },
  {
    name: "API Key",
    pattern: /(?:api[_-]?key|apikey|secret)[:\s=]["']?[a-zA-Z0-9_-]{16,}["']?/gi
  },
  { name: "AWS Key", pattern: /AKIA[0-9A-Z]{16}/g },
  {
    name: "Password",
    pattern: /(?:password|passwd|pwd)[:\s=]["']?[^\s"']{4,}["']?/gi
  },
  {
    name: "Token",
    pattern: /(?:token|bearer|auth)[:\s=]["']?[a-zA-Z0-9_.-]{20,}["']?/gi
  },
  {
    name: "Private Key",
    pattern: /-----BEGIN\s+(?:RSA\s+)?PRIVATE\s+KEY-----/gi
  },
  { name: "IP Address", pattern: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g },
  {
    name: "Path w/User",
    pattern: /(?:\/Users\/|\/home\/|C:\\Users\\)[a-zA-Z0-9._-]+/gi
  }
];

const VERDICT_ALIASES = {
  unreviewed: "unreviewed",
  approved: "approved",
  rejected: "rejected",
  flagged: "flagged",
  good: "approved",
  bad: "rejected",
  fail: "rejected",
  mixed: "flagged"
};

const VERDICT_LABELS = {
  unreviewed: "Unreviewed",
  approved: "Approved",
  rejected: "Rejected",
  flagged: "Flagged"
};

function normalizeVerdict(value) {
  const key = String(value || "").trim().toLowerCase();
  return VERDICT_ALIASES[key] || "unreviewed";
}

function getVerdictMeta(value) {
  const normalized = normalizeVerdict(value);
  return {
    value: normalized,
    label: VERDICT_LABELS[normalized] || normalized,
    className: `verdict-${normalized}`
  };
}

function setStatus(message, isError = false) {
  setStatusBase(reviewStatusEl, message, isError);
}

function setSaveStatus(message, isError = false) {
  setStatusBase(reviewSaveStatusEl, message, isError);
}

function setShareStatus(message, isError = false) {
  setStatusBase(shareStatusEl, message, isError);
}

function setZipStatus(message, isError = false) {
  if (!reviewZipStatusEl) return;
  setStatusBase(reviewZipStatusEl, message, isError);
}

function getRedactionConfig() {
  const customRegex = reviewCustomRegexEl
    ? reviewCustomRegexEl.value
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
    : [];
  return {
    redactSecrets: Boolean(redactSecretsEl?.checked),
    redactPii: Boolean(redactPiiEl?.checked),
    redactPaths: Boolean(redactPathsEl?.checked),
    maskCodeBlocks: Boolean(redactCodeBlocksEl?.checked),
    entropyDetection: Boolean(redactEntropyEl?.checked),
    customRegex
  };
}

function getStripFields() {
  if (!fieldList.length) return [];
  return fieldList
    .filter((field) => !selectedFields.has(field.path))
    .map((field) => field.path);
}

function updateFieldCount() {
  if (!reviewFieldCountEl) return;
  const total = fieldList.length;
  const included = selectedFields.size;
  reviewFieldCountEl.textContent =
    total === 0 ? "0 fields" : `${included} of ${total} fields`;
}

function renderFieldList() {
  if (!reviewFieldListEl) return;
  const query = reviewFieldSearchEl?.value.trim().toLowerCase() ?? "";
  reviewFieldListEl.innerHTML = "";
  const visible = fieldList.filter((field) =>
    field.path.toLowerCase().includes(query)
  );
  visible.forEach((field) => {
    const row = document.createElement("div");
    row.className = "field-item";
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = selectedFields.has(field.path);
    checkbox.addEventListener("change", () => {
      fieldsTouched = true;
      if (checkbox.checked) {
        selectedFields.add(field.path);
      } else {
        selectedFields.delete(field.path);
      }
      updateFieldCount();
      schedulePreview();
    });
    label.appendChild(checkbox);
    label.appendChild(document.createTextNode(field.path));
    const count = document.createElement("span");
    count.className = "field-count";
    count.textContent = String(field.count);
    row.appendChild(label);
    row.appendChild(count);
    reviewFieldListEl.appendChild(row);
  });
}

// --- Transcript List Rendering ---

function renderTranscriptList(items) {
  if (!reviewTranscriptListEl) return;

  if (reviewCountEl) {
    reviewCountEl.textContent = String(items.length);
  }

  if (items.length === 0) {
    reviewTranscriptListEl.innerHTML =
      '<div class="review-transcript-empty">No transcripts found</div>';
    return;
  }

  reviewTranscriptListEl.innerHTML = "";
  items.forEach((item) => {
    const el = document.createElement("div");
    el.className = "review-transcript-item";
    if (item.id === selectedId) {
      el.classList.add("selected");
    }
    el.dataset.id = item.id;

    const verdictMeta = getVerdictMeta(item.review?.verdict);

    el.innerHTML = `
      <div class="review-transcript-name">${escapeHtml(item.name || "Untitled")}</div>
      <div class="review-transcript-meta">
        <span class="review-transcript-agent">${escapeHtml(item.agent || "unknown")}</span>
        <span class="review-transcript-verdict ${verdictMeta.className}">${escapeHtml(verdictMeta.label)}</span>
        <span class="review-transcript-date">${formatTime(item.modifiedAt)}</span>
      </div>
    `;

    el.addEventListener("click", () => selectTranscript(item.id));
    reviewTranscriptListEl.appendChild(el);
  });
}

// --- Sensitive Pattern Scanning ---

function scanForSensitivePatterns(text) {
  const counts = {};
  let total = 0;

  for (const { name, pattern } of SENSITIVE_PATTERNS) {
    // Reset regex lastIndex for global patterns
    pattern.lastIndex = 0;
    const matches = text.match(pattern) || [];
    if (matches.length > 0) {
      counts[name] = matches.length;
      total += matches.length;
    }
  }

  return { counts, total };
}

function renderScanBanner(text) {
  if (!reviewScanCountsEl) return;

  if (!text) {
    reviewScanCountsEl.textContent =
      "Select a transcript to scan for sensitive patterns";
    return;
  }

  const { counts, total } = scanForSensitivePatterns(text);

  if (total === 0) {
    reviewScanCountsEl.innerHTML =
      '<span class="scan-clean">No sensitive patterns detected</span>';
    return;
  }

  const pills = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => {
      const severity = count > 10 ? "high" : count > 3 ? "medium" : "low";
      return `<span class="scan-pill scan-${severity}">${name}: ${count}</span>`;
    })
    .join("");

  reviewScanCountsEl.innerHTML = `
    <span class="scan-total">${total} potential issues found:</span>
    ${pills}
  `;
}

// --- Content Search ---

function performContentSearch(query) {
  if (!reviewSearchResultsEl || !currentPreview) return;

  if (!query.trim()) {
    reviewSearchResultsEl.innerHTML = "";
    return;
  }

  const text = currentPreview.previewOriginal || "";
  const lines = text.split("\n");
  const results = [];
  const lowerQuery = query.toLowerCase();

  lines.forEach((line, index) => {
    if (line.toLowerCase().includes(lowerQuery)) {
      results.push({ lineNum: index + 1, text: line });
    }
  });

  if (results.length === 0) {
    reviewSearchResultsEl.innerHTML =
      '<div class="search-no-results">No matches found</div>';
    return;
  }

  const maxResults = 20;
  const shown = results.slice(0, maxResults);

  reviewSearchResultsEl.innerHTML = `
    <div class="search-summary">${results.length} matches${results.length > maxResults ? ` (showing first ${maxResults})` : ""}</div>
    ${shown
      .map((r) => {
        const escaped = escapeHtml(r.text.substring(0, 200));
        const highlighted = escaped.replace(
          new RegExp(escapeHtml(query), "gi"),
          (match) => `<mark>${match}</mark>`
        );
        return `<div class="search-result"><span class="search-line-num">L${r.lineNum}:</span> ${highlighted}</div>`;
      })
      .join("")}
  `;
}

// --- Preview Rendering ---

function hideAllPreviews() {
  if (reviewPreviewEmptyEl) reviewPreviewEmptyEl.classList.add("hidden");
  if (reviewPreviewChatEl) reviewPreviewChatEl.classList.add("hidden");
  if (reviewPreviewNiceEl) reviewPreviewNiceEl.classList.add("hidden");
  if (reviewPreviewRawEl) reviewPreviewRawEl.classList.add("hidden");
  if (reviewPreviewDiffEl) reviewPreviewDiffEl.classList.add("hidden");
}

function getPreviewText(mode) {
  if (!currentPreview) return "";

  switch (mode) {
    case "original":
      return currentPreview.previewOriginal || "";
    case "redacted":
      return currentPreview.previewRedacted || "";
    case "diff":
    default:
      return currentPreview.previewOriginal || ""; // Diff uses both
  }
}

// Render inline track-changes style diff (like Word)
function renderInlineTrackChanges(original, redacted) {
  // Simple word-level diff for track changes view
  const originalWords = (original || "").split(/(\s+)/);
  const redactedWords = (redacted || "").split(/(\s+)/);

  const result = [];
  let i = 0,
    j = 0;

  while (i < originalWords.length || j < redactedWords.length) {
    const origWord = originalWords[i] || "";
    const redactWord = redactedWords[j] || "";

    if (origWord === redactWord) {
      result.push(escapeHtml(origWord));
      i++;
      j++;
    } else if (
      redactWord.includes("<") &&
      redactWord.includes(">") &&
      !origWord.includes("<")
    ) {
      // This looks like a redaction placeholder replacing original content
      result.push(`<del class="track-deleted">${escapeHtml(origWord)}</del>`);
      result.push(
        `<ins class="track-inserted">${escapeHtml(redactWord)}</ins>`
      );
      i++;
      j++;
    } else if (origWord && !redactWord) {
      result.push(`<del class="track-deleted">${escapeHtml(origWord)}</del>`);
      i++;
    } else if (!origWord && redactWord) {
      result.push(
        `<ins class="track-inserted">${escapeHtml(redactWord)}</ins>`
      );
      j++;
    } else {
      // Different words - show as deletion + insertion
      result.push(`<del class="track-deleted">${escapeHtml(origWord)}</del>`);
      result.push(
        `<ins class="track-inserted">${escapeHtml(redactWord)}</ins>`
      );
      i++;
      j++;
    }
  }

  return result.join("");
}

// Render chat bubbles with track changes for diff mode
function renderChatDiff(container, originalEntries, redactedEntries) {
  container.innerHTML = "";
  container.className = "conversation-view";

  const maxEntries = Math.max(originalEntries.length, redactedEntries.length);
  if (maxEntries === 0) {
    container.innerHTML =
      '<div class="conversation-empty">No messages to display</div>';
    return;
  }

  // Add metadata reminder banner
  const banner = document.createElement("div");
  banner.className = "chat-diff-banner";
  banner.innerHTML = `
    <span class="chat-diff-banner-icon">i</span>
    <span>Showing redaction changes. Use <strong>Formatted</strong> or <strong>Raw JSON</strong> tabs to see full metadata and field structure.</span>
  `;
  container.appendChild(banner);

  for (let i = 0; i < Math.min(maxEntries, 200); i++) {
    const origEntry = originalEntries[i] || {};
    const redactEntry = redactedEntries[i] || {};

    // Extract role, handling nested message structures
    const role =
      origEntry.role ||
      origEntry.message?.role ||
      origEntry.type ||
      redactEntry.role ||
      redactEntry.message?.role ||
      redactEntry.type ||
      "unknown";
    const origContent = extractEntryContent(origEntry);
    const redactContent = extractEntryContent(redactEntry);

    const bubble = document.createElement("div");
    bubble.className = `chat-bubble chat-bubble--${role}`;

    const roleDisplay =
      {
        user: "User",
        human: "User",
        assistant: "Assistant",
        ai: "Assistant",
        system: "System",
        tool: "Tool",
        "tool-result": "Result"
      }[role] || role;

    bubble.innerHTML = `
      <div class="chat-bubble-role">${escapeHtml(roleDisplay)}</div>
      <div class="chat-bubble-content chat-bubble-trackchanges">${renderInlineTrackChanges(origContent, redactContent)}</div>
    `;

    container.appendChild(bubble);
  }

  if (maxEntries > 200) {
    const truncated = document.createElement("div");
    truncated.className = "conversation-truncated";
    truncated.textContent = `Showing 200 of ${maxEntries} messages`;
    container.appendChild(truncated);
  }
}

// Extract content from entry for display
// Handles various transcript formats including nested Claude structures
function extractEntryContent(entry) {
  if (!entry) return "";

  // Direct string content
  if (typeof entry.content === "string") return entry.content;
  if (typeof entry.text === "string") return entry.text;

  // Nested message object (Claude transcript format)
  // e.g., { message: { role: "user", content: "..." } }
  if (entry.message && typeof entry.message === "object") {
    if (typeof entry.message.content === "string") return entry.message.content;
    if (Array.isArray(entry.message.content)) {
      return entry.message.content
        .map((item) => {
          if (typeof item === "string") return item;
          if (item?.text) return item.text;
          if (item?.type === "tool_use")
            return `[Tool: ${item.name || "unknown"}]`;
          if (item?.type === "tool_result") return `[Result]`;
          return "";
        })
        .filter(Boolean)
        .join("\n");
    }
  }

  // String message field
  if (typeof entry.message === "string") return entry.message;

  // Array content (Claude API format with text blocks)
  if (Array.isArray(entry.content)) {
    return entry.content
      .map((item) => {
        if (typeof item === "string") return item;
        if (item?.text) return item.text;
        if (item?.type === "tool_use")
          return `[Tool: ${item.name || "unknown"}]`;
        if (item?.type === "tool_result")
          return `[Result: ${String(item.content || "").slice(0, 100)}]`;
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }

  // Summary entry
  if (entry.summary) return entry.summary;

  // Fallback - don't show the whole JSON blob, just indicate complex content
  const keys = Object.keys(entry);
  if (keys.length > 3) {
    return `[Complex entry with ${keys.length} fields]`;
  }
  return JSON.stringify(entry).slice(0, 200);
}

function renderDiffHtml(original, redacted) {
  const originalLines = (original || "").split("\n");
  const redactedLines = (redacted || "").split("\n");
  const max = Math.max(originalLines.length, redactedLines.length);
  const rows = [];
  for (let i = 0; i < max; i += 1) {
    const left = originalLines[i] ?? "";
    const right = redactedLines[i] ?? "";
    if (left === right) {
      if (!left) continue;
      rows.push(`<span class="diff-line same">${escapeHtml(left)}</span>`);
    } else {
      if (left) {
        rows.push(
          `<span class="diff-line remove">- ${escapeHtml(left)}</span>`
        );
      }
      if (right) {
        rows.push(`<span class="diff-line add">+ ${escapeHtml(right)}</span>`);
      }
    }
  }
  return rows.join("") || '<span class="diff-line same">No changes.</span>';
}

// Render a value as rich HTML for the Full Data view
function renderJsonValue(value, depth = 0) {
  if (value === null) return '<span class="json-null">null</span>';
  if (value === undefined)
    return '<span class="json-undefined">undefined</span>';
  if (typeof value === "boolean")
    return `<span class="json-bool">${value}</span>`;
  if (typeof value === "number")
    return `<span class="json-number">${value}</span>`;
  if (typeof value === "string") {
    const escaped = escapeHtml(value);
    if (value.length > 200) {
      return `<span class="json-string json-string-long">"${escaped.slice(0, 200)}…"</span>`;
    }
    return `<span class="json-string">"${escaped}"</span>`;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '<span class="json-array">[]</span>';
    if (depth > 2)
      return `<span class="json-array">[${value.length} items]</span>`;
    const items = value.slice(0, 10).map((v) => renderJsonValue(v, depth + 1));
    const more =
      value.length > 10
        ? `<span class="json-more">…${value.length - 10} more</span>`
        : "";
    return `<span class="json-array">[${items.join(", ")}${more}]</span>`;
  }
  if (typeof value === "object") {
    const keys = Object.keys(value);
    if (keys.length === 0) return '<span class="json-object">{}</span>';
    if (depth > 2)
      return `<span class="json-object">{${keys.length} fields}</span>`;
    const pairs = keys
      .slice(0, 8)
      .map(
        (k) =>
          `<span class="json-key">${escapeHtml(k)}</span>: ${renderJsonValue(value[k], depth + 1)}`
      );
    const more =
      keys.length > 8
        ? `<span class="json-more">…${keys.length - 8} more</span>`
        : "";
    return `<span class="json-object">{${pairs.join(", ")}${more}}</span>`;
  }
  return escapeHtml(String(value));
}

// Render Full Data view - rich JSON viewer showing all transcript data
function renderFullDataView(container, entries, isRedacted = false) {
  if (!container) return;
  container.innerHTML = "";

  if (!entries || entries.length === 0) {
    container.innerHTML =
      '<div class="fulldata-empty">No entries to display</div>';
    return;
  }

  const html = [];
  html.push(`<div class="fulldata-header">`);
  html.push(`<span class="fulldata-count">${entries.length} entries</span>`);
  html.push(
    `<span class="fulldata-hint">Click an entry to expand/collapse</span>`
  );
  html.push(`</div>`);

  entries.forEach((entry, idx) => {
    const role = entry.role || entry.type || "unknown";
    const roleClass = `fulldata-role-${role}`;

    // Get a preview of the content
    let preview = "";
    if (typeof entry.content === "string") {
      preview = entry.content.slice(0, 80);
    } else if (entry.message) {
      preview = String(entry.message).slice(0, 80);
    } else if (entry.text) {
      preview = String(entry.text).slice(0, 80);
    }
    if (preview.length >= 80) preview += "…";

    html.push(`<details class="fulldata-entry ${roleClass}">`);
    html.push(`<summary class="fulldata-summary">`);
    html.push(`<span class="fulldata-idx">#${idx + 1}</span>`);
    html.push(`<span class="fulldata-role">${escapeHtml(role)}</span>`);
    html.push(`<span class="fulldata-preview">${escapeHtml(preview)}</span>`);
    html.push(`</summary>`);
    html.push(`<div class="fulldata-content">`);

    // Render all fields of the entry
    Object.entries(entry).forEach(([key, value]) => {
      html.push(`<div class="fulldata-field">`);
      html.push(`<span class="fulldata-field-key">${escapeHtml(key)}:</span>`);
      html.push(
        `<span class="fulldata-field-value">${renderJsonValue(value)}</span>`
      );
      html.push(`</div>`);
    });

    html.push(`</div>`);
    html.push(`</details>`);
  });

  container.innerHTML = html.join("");
}

// Render Raw JSON view - same data as Full Data but as formatted JSON text
function renderRawJsonView(container, entries, isRedacted = false) {
  if (!container) return;

  if (!entries || entries.length === 0) {
    container.textContent = "// No entries to display";
    return;
  }

  // Show as pretty-printed JSON array
  try {
    const jsonText = JSON.stringify(entries, null, 2);
    container.textContent = jsonText;
  } catch (e) {
    container.textContent = "// Error rendering JSON: " + e.message;
  }
}

// Render Full Data diff view - show entries with track-changes on changed fields
function renderFullDataDiff(container, originalEntries, redactedEntries) {
  if (!container) return;
  container.innerHTML = "";

  const maxEntries = Math.max(originalEntries.length, redactedEntries.length);
  if (maxEntries === 0) {
    container.innerHTML =
      '<div class="fulldata-empty">No entries to display</div>';
    return;
  }

  const html = [];
  html.push(`<div class="fulldata-header">`);
  html.push(`<span class="fulldata-count">${maxEntries} entries</span>`);
  html.push(
    `<span class="fulldata-hint">Red = original, Green = redacted</span>`
  );
  html.push(`</div>`);

  for (let idx = 0; idx < maxEntries; idx++) {
    const origEntry = originalEntries[idx] || {};
    const redactEntry = redactedEntries[idx] || {};
    const role =
      origEntry.role ||
      origEntry.type ||
      redactEntry.role ||
      redactEntry.type ||
      "unknown";

    html.push(`<details class="fulldata-entry fulldata-role-${role}" open>`);
    html.push(`<summary class="fulldata-summary">`);
    html.push(`<span class="fulldata-idx">#${idx + 1}</span>`);
    html.push(`<span class="fulldata-role">${escapeHtml(role)}</span>`);
    html.push(`</summary>`);
    html.push(`<div class="fulldata-content">`);

    // Get all keys from both entries
    const allKeys = new Set([
      ...Object.keys(origEntry),
      ...Object.keys(redactEntry)
    ]);

    allKeys.forEach((key) => {
      const origVal = origEntry[key];
      const redactVal = redactEntry[key];
      const origStr = JSON.stringify(origVal);
      const redactStr = JSON.stringify(redactVal);

      html.push(`<div class="fulldata-field">`);
      html.push(`<span class="fulldata-field-key">${escapeHtml(key)}:</span>`);

      if (origStr === redactStr) {
        // No change
        html.push(
          `<span class="fulldata-field-value">${renderJsonValue(origVal)}</span>`
        );
      } else {
        // Changed - show track changes
        html.push(`<span class="fulldata-field-value fulldata-field-changed">`);
        if (origVal !== undefined) {
          html.push(
            `<del class="track-deleted">${renderJsonValue(origVal)}</del>`
          );
        }
        if (redactVal !== undefined) {
          html.push(
            `<ins class="track-inserted">${renderJsonValue(redactVal)}</ins>`
          );
        }
        html.push(`</span>`);
      }
      html.push(`</div>`);
    });

    html.push(`</div>`);
    html.push(`</details>`);
  }

  container.innerHTML = html.join("");
}

function renderPreview() {
  hideAllPreviews();

  if (!currentPreview) {
    if (reviewPreviewEmptyEl) {
      reviewPreviewEmptyEl.classList.remove("hidden");
    }
    return;
  }

  const isRedacted = previewModeType === "redacted";
  const isDiff = previewModeType === "diff";
  const isOriginal = previewModeType === "original";

  // Get appropriate entries based on mode
  // Fall back to parsing from text if entries not available
  let entries = isOriginal
    ? currentPreview.entries || []
    : currentPreview.redactedEntries || currentPreview.entries || [];

  // If no entries, try to extract from preview text for display
  if (entries.length === 0 && currentPreview.previewOriginal) {
    const lines = currentPreview.previewOriginal
      .split("\n")
      .filter((l) => l.trim());
    entries = lines.map((line, i) => {
      // Try to parse role: content format
      const match = line.match(
        /^(user|assistant|system|human|ai|tool):\s*(.*)$/i
      );
      if (match) {
        return { role: match[1].toLowerCase(), content: match[2] };
      }
      return { role: i % 2 === 0 ? "user" : "assistant", content: line };
    });
  }

  // Get text content
  const originalText = currentPreview.previewOriginal || "";
  const redactedText = currentPreview.previewRedacted || "";
  const displayText = isOriginal ? originalText : redactedText;

  if (previewFormat === "chat") {
    if (reviewPreviewChatEl) {
      reviewPreviewChatEl.classList.remove("hidden");
      if (isDiff) {
        // For diff mode in chat, show track-changes style in bubbles
        const origEntries = currentPreview.entries || [];
        const redactEntries = currentPreview.redactedEntries || [];
        renderChatDiff(reviewPreviewChatEl, origEntries, redactEntries);
      } else {
        // Normal chat view
        renderConversation(reviewPreviewChatEl, entries, {
          showTimestamps: true,
          showToolCalls: true,
          showSystemMessages: true,
          redacted: isRedacted,
          maxEntries: 200
        });
      }
    }
  } else if (previewFormat === "nice") {
    // Full Data view - rich JSON viewer showing all transcript data
    if (reviewPreviewNiceEl) {
      reviewPreviewNiceEl.classList.remove("hidden");
      // Get the appropriate entries based on mode
      const viewEntries = isOriginal
        ? currentPreview.entries || []
        : currentPreview.redactedEntries || currentPreview.entries || [];
      if (isDiff) {
        // For diff, show original entries with visual diff indicators
        renderFullDataDiff(
          reviewPreviewNiceEl,
          currentPreview.entries || [],
          currentPreview.redactedEntries || []
        );
      } else {
        renderFullDataView(reviewPreviewNiceEl, viewEntries, isRedacted);
      }
    }
  } else if (previewFormat === "raw") {
    // Raw JSON view - same data as Full Data but as formatted JSON text
    if (reviewPreviewRawEl) {
      reviewPreviewRawEl.classList.remove("hidden");
      // Get the appropriate entries based on mode
      const viewEntries = isOriginal
        ? currentPreview.entries || []
        : currentPreview.redactedEntries || currentPreview.entries || [];
      if (isDiff) {
        // Show both original and redacted JSON side by side or interleaved
        const origJson = JSON.stringify(currentPreview.entries || [], null, 2);
        const redactJson = JSON.stringify(
          currentPreview.redactedEntries || [],
          null,
          2
        );
        reviewPreviewRawEl.innerHTML = renderDiffHtml(origJson, redactJson);
      } else {
        renderRawJsonView(reviewPreviewRawEl, viewEntries, isRedacted);
      }
    }
  }
}

function renderPreviewSummary() {
  if (!currentPreview) {
    if (reviewRedactionPillsEl) reviewRedactionPillsEl.innerHTML = "";
    if (reviewRedactionWarningsEl) reviewRedactionWarningsEl.textContent = "";
    return;
  }

  const report = currentPreview.redactionReport || {
    totalRedactions: 0,
    counts: {},
    enabledCategories: [],
    skippedLines: 0,
    residueWarnings: [],
    customRegexErrors: []
  };

  if (reviewRedactionPillsEl) {
    reviewRedactionPillsEl.innerHTML = "";
    const pills = [];
    pills.push(`Redactions ${report.totalRedactions}`);
    if (report.skippedLines > 0) {
      pills.push(`Skipped ${report.skippedLines}`);
    }
    if (report.enabledCategories?.length) {
      pills.push(`Enabled ${report.enabledCategories.join(", ")}`);
    }
    const counts = Object.entries(report.counts || {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([key, value]) => `${key} ${value}`);
    pills.push(...counts);
    if (report.customRegexErrors?.length) {
      pills.push(`Regex errors ${report.customRegexErrors.length}`);
    }
    if (currentPreview.rawTruncated) {
      pills.push("Preview truncated");
    }
    pills.forEach((text) => {
      const pill = document.createElement("span");
      pill.className = "pill";
      pill.textContent = text;
      reviewRedactionPillsEl.appendChild(pill);
    });
  }

  if (reviewRedactionWarningsEl) {
    reviewRedactionWarningsEl.textContent =
      report.residueWarnings?.join(" ") || "";
  }
}

function schedulePreview() {
  if (!selectedId) return;
  if (previewTimer) clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    void loadPreparedPreview(selectedId);
  }, 400);
}

function renderMeta(transcript) {
  if (!reviewMetaEl) return;
  if (!transcript) {
    reviewMetaEl.innerHTML =
      '<div class="meta-empty">No transcript selected</div>';
    return;
  }
  const rows = [
    ["Name", transcript.name],
    ["Agent", transcript.agent],
    ["Modified", new Date(transcript.modifiedAt).toLocaleString()],
    ["Size", formatBytes(transcript.sizeBytes)],
    ["Messages", transcript.messageCount ?? "—"]
  ];
  renderMetaGrid(reviewMetaEl, rows);
}

function applyFilters() {
  const search = reviewSearchEl?.value.trim().toLowerCase() || "";
  const agent = reviewAgentEl?.value.trim().toLowerCase() || "";
  const verdict = reviewVerdictFilterEl?.value.trim().toLowerCase() || "";
  const verdictFilter = verdict ? normalizeVerdict(verdict) : "";
  const shareOnly = reviewFilterShareEl?.checked || false;
  const quarantineOnly = reviewFilterQuarantineEl?.checked || false;

  const filtered = transcripts.filter((item) => {
    const agentValue = (item.agent ?? "").toLowerCase();
    if (agent && agentValue !== agent) return false;
    const itemVerdict = normalizeVerdict(item.review?.verdict ?? "unreviewed");
    if (verdictFilter && itemVerdict !== verdictFilter) {
      return false;
    }
    if (shareOnly && !item.review?.shareApproved) return false;
    if (quarantineOnly && !item.review?.quarantine) return false;
    if (!search) return true;
    const haystack = `${item.name} ${item.path}`.toLowerCase();
    return haystack.includes(search);
  });

  renderTranscriptList(filtered);

  // Also update legacy table if present
  if (reviewTableEl) {
    renderTable({
      container: reviewTableEl,
      columns: [
        { key: "name", label: "Name" },
        { key: "agent", label: "Agent" },
        { key: "modifiedAt", label: "Modified" }
      ],
      items: filtered,
      getRowId: (item) => item.id,
      getCell: (item, column) => {
        if (column.key === "modifiedAt") {
          return { text: new Date(item.modifiedAt).toLocaleString() };
        }
        return { text: item[column.key] ?? "" };
      },
      emptyMessage: "No transcripts found.",
      highlightId: selectedId
    });
  }
}

async function loadTranscripts(force = false) {
  if (IS_STATIC_MODE) return;
  setStatus("Loading...");
  try {
    const response = await proxyRequest({
      url: `${REVIEW_BASE}/api/transcripts${force ? "?refresh=1" : ""}`,
      method: "GET"
    });
    const parsed = safeJsonParse(response.body);
    if (!parsed || response.status >= 400) {
      throw new Error("fetch_failed");
    }
    transcripts = parsed.transcripts ?? [];
    setStatus(`${transcripts.length} transcripts`);
    applyFilters();
  } catch (error) {
    setStatus("Failed to load", true);
  }
}

async function loadPreparedPreview(id) {
  const requestId = (previewRequestId += 1);
  const config = getRedactionConfig();
  const stripFields = getStripFields();

  if (IS_STATIC_MODE) {
    const transcript = transcripts.find((item) => item.id === id);
    if (!transcript || !transcript.entries) {
      return;
    }
    const prepared = prepareSession(
      transcript.entries,
      config,
      stripFields,
      PREVIEW_LINES,
      PREVIEW_CHARS
    );
    if (requestId !== previewRequestId) return;
    currentPreview = prepared;
    fieldList = prepared.fieldsPresent || [];
    if (!fieldsTouched) {
      if (selectedFields.size === 0) {
        selectedFields = new Set(fieldList.map((field) => field.path));
      } else {
        fieldList.forEach((field) => selectedFields.add(field.path));
      }
    }
    updateFieldCount();
    renderFieldList();
    renderMeta(transcript);
    renderPreview();
    renderPreviewSummary();
    renderScanBanner(prepared.previewOriginal || "");
    return;
  }

  try {
    const response = await proxyRequest({
      url: `${REVIEW_BASE}/api/transcripts/${encodeURIComponent(id)}/prepare`,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        redaction: config,
        stripFields,
        previewLines: PREVIEW_LINES,
        previewChars: PREVIEW_CHARS
      })
    });
    const parsed = safeJsonParse(response.body);
    if (!parsed || response.status >= 400) {
      throw new Error("prepare_failed");
    }
    if (requestId !== previewRequestId) return;
    currentPreview = parsed;
    fieldList = parsed.fieldsPresent ?? [];
    if (!fieldsTouched) {
      if (selectedFields.size === 0) {
        selectedFields = new Set(fieldList.map((field) => field.path));
      } else {
        fieldList.forEach((field) => selectedFields.add(field.path));
      }
    }
    updateFieldCount();
    renderFieldList();
    renderMeta(parsed.transcript);
    renderPreview();
    renderPreviewSummary();
    renderScanBanner(parsed.previewOriginal || "");
  } catch (error) {
    if (requestId !== previewRequestId) return;
    currentPreview = null;
    renderPreview();
  }
}

async function loadAnnotation(id) {
  if (IS_STATIC_MODE) return;
  setSaveStatus("Loading...");
  try {
    const response = await proxyRequest({
      url: `${REVIEW_BASE}/api/reviews/${encodeURIComponent(id)}`,
      method: "GET"
    });
    if (response.status === 404) {
      if (reviewVerdictEl) reviewVerdictEl.value = "unreviewed";
      if (reviewTagsEl) reviewTagsEl.value = "";
      if (reviewNotesEl) reviewNotesEl.value = "";
      if (reviewShareApprovedEl) reviewShareApprovedEl.checked = false;
      if (reviewQuarantineEl) reviewQuarantineEl.checked = false;
      setSaveStatus("No annotation yet.");
      return;
    }
    const parsed = safeJsonParse(response.body);
    if (!parsed || response.status >= 400) {
      throw new Error("load_failed");
    }
    const annotation = parsed.annotation ?? {};
    if (reviewVerdictEl)
      reviewVerdictEl.value = normalizeVerdict(annotation.verdict ?? "unreviewed");
    if (reviewTagsEl) reviewTagsEl.value = (annotation.tags ?? []).join(", ");
    if (reviewNotesEl) reviewNotesEl.value = annotation.notes ?? "";
    if (reviewShareApprovedEl)
      reviewShareApprovedEl.checked = Boolean(annotation.shareApproved);
    if (reviewQuarantineEl)
      reviewQuarantineEl.checked = Boolean(annotation.quarantine);
    setSaveStatus("Loaded.");
  } catch (error) {
    setSaveStatus("Failed to load.", true);
  }
}

// --- Enrichment Functions ---

async function loadEnrichmentSettings() {
  if (IS_STATIC_MODE || enrichmentSettings) return;
  try {
    const response = await proxyRequest({
      url: `${REVIEW_BASE}/api/settings`,
      method: "GET"
    });
    const parsed = safeJsonParse(response.body);
    if (parsed?.settings?.review?.enrichment) {
      enrichmentSettings = parsed.settings.review.enrichment;
    } else {
      enrichmentSettings = {
        qualityScoring: { enabled: false },
        commentary: { enabled: false },
        llmAnalysis: { enabled: false, provider: "disabled" },
        shareChecklist: { enabled: true, requireAllSteps: false }
      };
    }
  } catch {
    enrichmentSettings = {
      qualityScoring: { enabled: false },
      commentary: { enabled: false },
      llmAnalysis: { enabled: false, provider: "disabled" },
      shareChecklist: { enabled: true, requireAllSteps: false }
    };
  }
}

async function loadEnrichmentData(id) {
  if (IS_STATIC_MODE) {
    currentQualityScore = null;
    currentCommentary = null;
    currentLlmAnalysis = null;
    currentChecklist = getEmptyChecklist();
    return;
  }

  try {
    const response = await proxyRequest({
      url: `${REVIEW_BASE}/api/reviews/${encodeURIComponent(id)}`,
      method: "GET"
    });
    if (response.status === 404) {
      currentQualityScore = null;
      currentCommentary = null;
      currentLlmAnalysis = null;
      currentChecklist = getEmptyChecklist();
      return;
    }
    const parsed = safeJsonParse(response.body);
    if (parsed?.annotation) {
      currentQualityScore = parsed.annotation.qualityScore || null;
      currentCommentary = parsed.annotation.commentary || null;
      currentLlmAnalysis = parsed.annotation.llmAnalysis || null;
      currentChecklist =
        parsed.annotation.shareChecklist || getEmptyChecklist();
    }
  } catch {
    currentQualityScore = null;
    currentCommentary = null;
    currentLlmAnalysis = null;
    currentChecklist = getEmptyChecklist();
  }
}

async function saveQualityScore(score) {
  if (IS_STATIC_MODE || !selectedId) return;
  await proxyRequest({
    url: `${REVIEW_BASE}/api/reviews/${encodeURIComponent(selectedId)}/quality`,
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(score)
  });
  currentQualityScore = score;
}

async function saveCommentary(commentary) {
  if (IS_STATIC_MODE || !selectedId) return;
  await proxyRequest({
    url: `${REVIEW_BASE}/api/reviews/${encodeURIComponent(selectedId)}/commentary`,
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(commentary)
  });
  currentCommentary = commentary;
}

async function saveMessageComment(messageIndex, comment) {
  if (IS_STATIC_MODE || !selectedId) return;
  await proxyRequest({
    url: `${REVIEW_BASE}/api/reviews/${encodeURIComponent(selectedId)}/commentary/message`,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(comment)
  });
  // Update local state
  if (!currentCommentary) {
    currentCommentary = getEmptyCommentary();
  }
  const idx = currentCommentary.messageComments.findIndex(
    (c) => c.messageIndex === messageIndex
  );
  if (idx >= 0) {
    currentCommentary.messageComments[idx] = comment;
  } else {
    currentCommentary.messageComments.push(comment);
  }
}

async function updateChecklistStep(stepId, value) {
  if (IS_STATIC_MODE || !selectedId) return;
  await proxyRequest({
    url: `${REVIEW_BASE}/api/reviews/${encodeURIComponent(selectedId)}/checklist`,
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ step: stepId, value })
  });
  // Update local state
  if (!currentChecklist) {
    currentChecklist = getEmptyChecklist();
  }
  currentChecklist[stepId] = value;
  if (value) {
    currentChecklist[`${stepId}At`] = new Date().toISOString();
  } else {
    delete currentChecklist[`${stepId}At`];
  }
  renderEnrichmentPanels();
}

async function runLlmAnalysis(features) {
  if (IS_STATIC_MODE || !selectedId) {
    return { ok: false, error: "static_mode" };
  }
  const response = await proxyRequest({
    url: `${REVIEW_BASE}/api/reviews/${encodeURIComponent(selectedId)}/analyze`,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ features })
  });
  const parsed = safeJsonParse(response.body);
  if (response.status >= 400 || !parsed?.ok) {
    return { ok: false, error: parsed?.error || "analysis_failed" };
  }
  currentLlmAnalysis = parsed.analysis;
  return parsed;
}

function applyLlmAnalysisToAnnotation(analysis) {
  // Apply suggested tags
  if (analysis.suggestedTags?.length && reviewTagsEl) {
    const existingTags = reviewTagsEl.value
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    const newTags = [...new Set([...existingTags, ...analysis.suggestedTags])];
    reviewTagsEl.value = newTags.join(", ");
  }
  // Apply quality score
  if (analysis.qualityAssessment && currentQualityScore === null) {
    currentQualityScore = analysis.qualityAssessment;
    renderEnrichmentPanels();
  }
}

function renderEnrichmentPanels() {
  const settings = enrichmentSettings || {
    qualityScoring: { enabled: false },
    commentary: { enabled: false },
    llmAnalysis: { enabled: false, provider: "disabled" },
    shareChecklist: { enabled: true, requireAllSteps: false }
  };

  // Quality Score Panel
  renderQualityScorePanel(qualityScoreContentEl, {
    score: currentQualityScore || {},
    dimensions: settings.qualityScoring?.dimensions || [
      "helpful",
      "educational",
      "accurate"
    ],
    customDimensions: settings.qualityScoring?.customDimensions || [],
    enabled: settings.qualityScoring?.enabled || false,
    onSave: saveQualityScore
  });

  // Commentary Panel
  renderCommentaryPanel(commentaryContentEl, {
    commentary: currentCommentary || {},
    enabled: settings.commentary?.enabled || false,
    onSave: saveCommentary
  });

  // LLM Analysis Panel
  renderLlmAnalysisPanel(llmAnalysisContentEl, {
    analysis: currentLlmAnalysis,
    enabled: settings.llmAnalysis?.enabled || false,
    provider: settings.llmAnalysis?.provider || "disabled",
    enabledFeatures: settings.llmAnalysis?.features || ["summary", "tags"],
    onAnalyze: runLlmAnalysis,
    onApply: applyLlmAnalysisToAnnotation
  });

  // Share Checklist Panel
  renderShareChecklistPanel(shareChecklistContentEl, {
    checklist: currentChecklist || {},
    enabled: settings.shareChecklist?.enabled !== false,
    requireAllSteps: settings.shareChecklist?.requireAllSteps || false,
    onStepChange: updateChecklistStep,
    onRiskScan: () => {
      // Trigger a scan - the banner already shows scan results
      const text = currentPreview?.previewOriginal || "";
      renderScanBanner(text);
    },
    onApplyRedaction: () => {
      // Redaction is already applied in current preview
    }
  });

  // Attach inline comment handlers if commentary is enabled
  if (settings.commentary?.enabled && settings.commentary?.inlineNotesEnabled) {
    const container =
      previewFormat === "chat"
        ? reviewPreviewChatEl
        : previewFormat === "nice"
          ? reviewPreviewNiceEl
          : null;
    if (container) {
      attachMessageCommentHandlers(container, {
        commentary: currentCommentary || {},
        enabled: true,
        onMessageComment: saveMessageComment
      });
    }
  }
}

async function selectTranscript(id) {
  selectedId = id;
  selectedExampleId = null;
  updateExampleSelection();
  applyFilters();
  await loadPreparedPreview(id);
  if (!IS_STATIC_MODE) {
    await loadAnnotation(id);
    await loadEnrichmentData(id);
  }
  renderEnrichmentPanels();
  if (sharePathEl) sharePathEl.textContent = "";
  setShareStatus("Idle");

  // Clear content search
  if (reviewContentSearchEl) reviewContentSearchEl.value = "";
  if (reviewSearchResultsEl) reviewSearchResultsEl.innerHTML = "";
}

// Update example item selection state
function updateExampleSelection() {
  if (!reviewExamplesListEl) return;
  reviewExamplesListEl
    .querySelectorAll(".review-example-item")
    .forEach((el) => {
      if (el.dataset.example === selectedExampleId) {
        el.classList.add("selected");
      } else {
        el.classList.remove("selected");
      }
    });
}

// Load and display a tutorial example
async function selectExample(exampleId) {
  const example = TUTORIAL_EXAMPLES.find((e) => e.id === exampleId);
  if (!example) return;

  setStatus(`Loading ${example.name}...`);
  selectedExampleId = exampleId;
  selectedId = null;
  updateExampleSelection();
  applyFilters(); // Deselect any transcript

  try {
    const response = await fetch(example.file);
    if (!response.ok) throw new Error("Failed to load example");

    const rawText = await response.text();
    const { entries } = parseJsonLines(rawText);

    if (entries.length === 0) {
      setStatus("Example file is empty", true);
      return;
    }

    // Prepare the example like a transcript
    const config = getRedactionConfig();
    const stripFields = getStripFields();
    const prepared = prepareSession(
      entries,
      config,
      stripFields,
      PREVIEW_LINES,
      PREVIEW_CHARS
    );

    currentPreview = prepared;
    fieldList = prepared.fieldsPresent || [];
    if (!fieldsTouched) {
      selectedFields = new Set(fieldList.map((f) => f.path));
    }
    updateFieldCount();
    renderFieldList();

    // Render meta for example
    renderMeta({
      name: example.name,
      agent: "tutorial",
      modifiedAt: Date.now(),
      sizeBytes: rawText.length,
      messageCount: entries.length
    });

    renderPreview();
    renderPreviewSummary();
    renderScanBanner(prepared.previewOriginal || "");
    setStatus(`Loaded ${example.name} (${entries.length} messages)`);

    // Clear annotation fields since examples don't have annotations
    if (reviewVerdictEl) reviewVerdictEl.value = "unreviewed";
    if (reviewTagsEl) reviewTagsEl.value = "";
    if (reviewNotesEl) reviewNotesEl.value = "";
    if (reviewShareApprovedEl) reviewShareApprovedEl.checked = false;
    if (reviewQuarantineEl) reviewQuarantineEl.checked = false;
    setSaveStatus("Tutorial example (read-only)");

    // Clear export
    if (sharePathEl) sharePathEl.textContent = "";
    setShareStatus("Ready to export");
  } catch (error) {
    setStatus(`Failed to load ${example.name}`, true);
    console.error("Example load error:", error);
  }
}

async function saveAnnotation() {
  if (!selectedId && !selectedExampleId) {
    setSaveStatus("Select a transcript first.", true);
    return;
  }

  const tags =
    reviewTagsEl?.value
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean) || [];

  const annotation = {
    verdict: reviewVerdictEl?.value || "unreviewed",
    tags,
    notes: reviewNotesEl?.value || "",
    shareApproved: reviewShareApprovedEl?.checked || false,
    quarantine: reviewQuarantineEl?.checked || false
  };

  // In static mode, save locally to the transcript object
  if (IS_STATIC_MODE) {
    const transcript = transcripts.find((t) => t.id === selectedId);
    if (transcript) {
      transcript.review = annotation;
      applyFilters(); // Update list display
      setSaveStatus("Saved locally (this session only).");
    } else {
      setSaveStatus("Annotation stored (for export).");
    }
    return;
  }

  // Server mode: persist to API
  setSaveStatus("Saving...");
  try {
    const response = await proxyRequest({
      url: `${REVIEW_BASE}/api/reviews/${encodeURIComponent(selectedId)}`,
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(annotation)
    });
    if (response.status >= 400) {
      throw new Error("save_failed");
    }
    setSaveStatus("Saved.");
    await loadTranscripts();
  } catch (error) {
    setSaveStatus("Failed to save.", true);
  }
}

async function createShareBundle() {
  if (!currentPreview) {
    setShareStatus("Select a transcript first.", true);
    return;
  }

  const format = shareFormatEl?.value || "bundle";
  const entries =
    currentPreview.redactedEntries || currentPreview.entries || [];

  if (entries.length === 0) {
    setShareStatus("No entries to export.", true);
    return;
  }

  // In static mode, do client-side export
  if (IS_STATIC_MODE) {
    setShareStatus("Exporting...");
    try {
      const transcript = transcripts.find((t) => t.id === selectedId);
      const name = transcript?.name || selectedExampleId || "transcript";
      const safeName = name.replace(/[^a-zA-Z0-9_-]/g, "_");
      const timestamp = new Date().toISOString().slice(0, 10);

      let blob;
      let filename;

      if (format === "jsonl") {
        blob = exportEntriesAsJsonl(entries);
        filename = `${safeName}_${timestamp}.jsonl`;
      } else if (format === "markdown") {
        blob = exportEntriesAsMarkdown(entries, name);
        filename = `${safeName}_${timestamp}.md`;
      } else {
        // Default: bundle
        const annotation = shareIncludeAnnotationEl?.checked
          ? {
              verdict: reviewVerdictEl?.value || "unreviewed",
              tags:
                reviewTagsEl?.value
                  .split(",")
                  .map((t) => t.trim())
                  .filter(Boolean) || [],
              shareApproved: reviewShareApprovedEl?.checked || false,
              quarantine: reviewQuarantineEl?.checked || false
            }
          : null;
        blob = exportEntriesAsBundle(entries, annotation);
        filename = `${safeName}_${timestamp}.json`;
      }

      downloadBlob(blob, filename);
      setShareStatus(`Downloaded: ${filename}`);
      if (sharePathEl) sharePathEl.textContent = "";
    } catch (error) {
      setShareStatus("Export failed.", true);
    }
    return;
  }

  // Server mode: use API
  if (!selectedId) {
    setShareStatus("Select a transcript first.", true);
    return;
  }
  setShareStatus("Processing...");
  if (sharePathEl) sharePathEl.textContent = "";
  try {
    const config = getRedactionConfig();
    const response = await proxyRequest({
      url: `${REVIEW_BASE}/api/reviews/${encodeURIComponent(selectedId)}/share`,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        format,
        includeAnnotation: shareIncludeAnnotationEl?.checked || false,
        redaction: config,
        stripFields: getStripFields()
      })
    });
    const parsed = safeJsonParse(response.body);
    if (!parsed || response.status >= 400) {
      throw new Error("share_failed");
    }
    setShareStatus("Export created.");
    if (sharePathEl) sharePathEl.textContent = parsed.outputPath ?? "";
  } catch (error) {
    setShareStatus("Failed to export.", true);
  }
}

// --- ZIP Mode ---

function inferZipSource(path, override) {
  if (override && override !== "auto") return override;
  const lower = path.toLowerCase();
  if (lower.includes("claude")) return "claude";
  if (lower.includes("codex")) return "codex";
  if (lower.includes("opencode")) return "opencode";
  return "unknown";
}

function buildZipTranscript({ entry, rawText, entries, source }) {
  const fileName = entry.path_in_zip || entry.path || "session.jsonl";
  const nameHint = entry.original_path_hint || fileName;
  const nameParts = nameHint.split("/");
  const name = nameParts[nameParts.length - 1] || fileName;
  const modifiedAt = entry.mtime_utc
    ? new Date(entry.mtime_utc).getTime()
    : Date.now();
  const messageCount = Array.isArray(entries)
    ? entries.filter((item) => item && typeof item === "object").length
    : null;
  return {
    id: `${source}:${entry.sha256 || fileName}`,
    agent: source,
    path: fileName,
    name,
    projectDir: null,
    modifiedAt,
    sizeBytes: entry.bytes || rawText.length,
    messageCount,
    startTime: null,
    endTime: null,
    annotationPath: null,
    entries
  };
}

async function importZipFile(file, sourceOverride) {
  const fflate = window.fflate;
  if (!fflate?.unzipSync) {
    setZipStatus("ZIP support unavailable.", true);
    return;
  }
  setZipStatus("Importing...");
  try {
    const buffer = await file.arrayBuffer();
    const entries = fflate.unzipSync(new Uint8Array(buffer));
    const decoder = new TextDecoder();
    const manifestBytes = entries["export_manifest.json"];
    const manifest = manifestBytes
      ? JSON.parse(decoder.decode(manifestBytes))
      : null;
    const newTranscripts = [];

    if (manifest?.files?.length) {
      for (const entry of manifest.files) {
        const fileBytes = entries[entry.path_in_zip];
        if (!fileBytes) continue;
        const rawText = decoder.decode(fileBytes);
        let parsedEntries = [];
        if (entry.path_in_zip.endsWith(".jsonl")) {
          parsedEntries = parseJsonLines(rawText).entries;
        } else {
          try {
            const json = JSON.parse(rawText);
            if (Array.isArray(json)) {
              parsedEntries = json;
            } else if (Array.isArray(json.messages)) {
              parsedEntries = json.messages;
            } else {
              parsedEntries = [json];
            }
          } catch {
            parsedEntries = [];
          }
        }
        const source = inferZipSource(entry.path_in_zip, sourceOverride);
        newTranscripts.push(
          buildZipTranscript({
            entry,
            rawText,
            entries: parsedEntries,
            source
          })
        );
      }
    } else {
      Object.keys(entries).forEach((path) => {
        if (!path.endsWith(".jsonl") && !path.endsWith(".json")) return;
        const rawText = decoder.decode(entries[path]);
        let parsedEntries = [];
        if (path.endsWith(".jsonl")) {
          parsedEntries = parseJsonLines(rawText).entries;
        } else {
          try {
            const json = JSON.parse(rawText);
            parsedEntries = Array.isArray(json) ? json : [json];
          } catch {
            parsedEntries = [];
          }
        }
        const source = inferZipSource(path, sourceOverride);
        newTranscripts.push(
          buildZipTranscript({
            entry: { path_in_zip: path, bytes: rawText.length },
            rawText,
            entries: parsedEntries,
            source
          })
        );
      });
    }

    transcripts = transcripts.concat(newTranscripts);
    setStatus(`${transcripts.length} transcripts`);
    applyFilters();
    setZipStatus(`Imported ${newTranscripts.length} sessions.`);
  } catch (error) {
    setZipStatus("Failed to import ZIP.", true);
  }
}

// --- Event Listeners ---

const toggleAuto = createAutoRefresh(() => void loadTranscripts(), 10000);

// Sidebar filters
if (reviewRefreshEl) {
  reviewRefreshEl.addEventListener("click", () => loadTranscripts(true));
}
if (reviewAutoEl) {
  reviewAutoEl.addEventListener("change", () =>
    toggleAuto(reviewAutoEl.checked)
  );
}
if (reviewSearchEl) {
  reviewSearchEl.addEventListener("input", applyFilters);
}
if (reviewAgentEl) {
  reviewAgentEl.addEventListener("change", applyFilters);
}
if (reviewVerdictFilterEl) {
  reviewVerdictFilterEl.addEventListener("change", applyFilters);
}
if (reviewFilterShareEl) {
  reviewFilterShareEl.addEventListener("change", applyFilters);
}
if (reviewFilterQuarantineEl) {
  reviewFilterQuarantineEl.addEventListener("change", applyFilters);
}

// Tutorial examples
if (reviewExamplesListEl) {
  reviewExamplesListEl.addEventListener("click", (event) => {
    const item = event.target.closest(".review-example-item");
    if (!item || !item.dataset.example) return;
    selectExample(item.dataset.example);
  });
}

// Format buttons (chat/nice/raw)
document.querySelectorAll(".review-format-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document
      .querySelectorAll(".review-format-btn")
      .forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    previewFormat = btn.dataset.format || "chat";
    renderPreview();
  });
});

// Mode buttons (original/diff/redacted)
document.querySelectorAll(".review-mode-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document
      .querySelectorAll(".review-mode-btn")
      .forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    previewModeType = btn.dataset.mode || "diff";
    renderPreview();
  });
});

// Content search
if (reviewContentSearchEl) {
  reviewContentSearchEl.addEventListener("input", () => {
    if (contentSearchTimer) clearTimeout(contentSearchTimer);
    contentSearchTimer = setTimeout(() => {
      performContentSearch(reviewContentSearchEl.value);
    }, 300);
  });
}

// Redaction settings
[
  redactSecretsEl,
  redactPiiEl,
  redactPathsEl,
  redactCodeBlocksEl,
  redactEntropyEl
].forEach((el) => {
  if (!el) return;
  el.addEventListener("change", schedulePreview);
});
if (reviewCustomRegexEl) {
  reviewCustomRegexEl.addEventListener("input", schedulePreview);
}

// Field controls
if (reviewFieldSearchEl) {
  reviewFieldSearchEl.addEventListener("input", renderFieldList);
}
if (reviewFieldSelectAllEl) {
  reviewFieldSelectAllEl.addEventListener("click", () => {
    fieldsTouched = true;
    selectedFields = new Set(fieldList.map((field) => field.path));
    updateFieldCount();
    renderFieldList();
    schedulePreview();
  });
}
if (reviewFieldClearEl) {
  reviewFieldClearEl.addEventListener("click", () => {
    fieldsTouched = true;
    selectedFields = new Set();
    updateFieldCount();
    renderFieldList();
    schedulePreview();
  });
}

// Annotation
if (reviewSaveEl) {
  reviewSaveEl.addEventListener("click", saveAnnotation);
}

// Export
if (shareCreateEl) {
  shareCreateEl.addEventListener("click", createShareBundle);
}

// ZIP mode
if (reviewZipFileEl) {
  reviewZipFileEl.addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    void importZipFile(file, reviewZipSourceEl?.value ?? "auto");
  });
}

// Legacy table click handler
if (reviewTableEl) {
  reviewTableEl.addEventListener("click", (event) => {
    const row = event.target.closest("tr");
    if (!row || !row.dataset.id) return;
    selectTranscript(row.dataset.id);
  });
}

// --- Initialization ---

if (IS_STATIC_MODE) {
  // Show ZIP upload panel
  if (reviewZipPanelEl) reviewZipPanelEl.classList.remove("hidden");

  // Annotation works locally (not persisted to server)
  // Keep annotation panel visible but update messaging
  if (reviewSaveEl) {
    reviewSaveEl.textContent = "Save (local only)";
    reviewSaveEl.title = "Annotations are stored locally in this session only";
  }

  // Keep export panel visible - it uses client-side download
  // Just update the button text to be clearer
  if (shareCreateEl) {
    shareCreateEl.textContent = "Download Redacted";
  }

  setStatus("Static mode: Upload a ZIP or use tutorial examples.");
  setSaveStatus("Annotations are local only (not persisted)");

  // Disable server-dependent features
  if (reviewAutoEl) {
    reviewAutoEl.checked = false;
    reviewAutoEl.disabled = true;
  }
  if (reviewRefreshEl) reviewRefreshEl.disabled = true;

  // Render enrichment panels with defaults
  renderEnrichmentPanels();

  // Filter controls still work on loaded transcripts
  // Just disable the server-synced verdict filtering
} else {
  if (reviewZipPanelEl) reviewZipPanelEl.classList.add("hidden");
  // Load settings first, then transcripts
  loadEnrichmentSettings().then(() => {
    renderEnrichmentPanels();
    loadTranscripts();
  });
}
