/**
 * Diff Renderer
 * Renders side-by-side comparison of original vs redacted content.
 */

import { escapeHtml } from "./ui.js";

/**
 * Create a diff line element.
 */
function createDiffLineHtml(content, lineNum, side, changed = false) {
  const changedClass = changed ? " diff-line--changed" : "";
  return `
    <div class="diff-line${changedClass}">
      <span class="diff-line-number">${lineNum}</span>
      <span class="diff-line-content">${content}</span>
    </div>
  `;
}

/**
 * Find inline differences between two strings and wrap them in spans.
 */
function highlightInlineDiff(original, redacted) {
  // Simple word-level diff
  const origWords = original.split(/(\s+)/);
  const redWords = redacted.split(/(\s+)/);

  let origHtml = "";
  let redHtml = "";

  const maxLen = Math.max(origWords.length, redWords.length);

  for (let i = 0; i < maxLen; i++) {
    const origWord = origWords[i] ?? "";
    const redWord = redWords[i] ?? "";

    if (origWord === redWord) {
      origHtml += escapeHtml(origWord);
      redHtml += escapeHtml(redWord);
    } else {
      if (origWord) {
        origHtml += `<span class="diff-highlight diff-highlight--removed">${escapeHtml(origWord)}</span>`;
      }
      if (redWord) {
        // Check if it's a redaction placeholder
        const isPlaceholder = /^<[A-Z_]+>$/.test(redWord);
        const cls = isPlaceholder
          ? "diff-highlight--redacted"
          : "diff-highlight--added";
        redHtml += `<span class="diff-highlight ${cls}">${escapeHtml(redWord)}</span>`;
      }
    }
  }

  return { origHtml, redHtml };
}

/**
 * Render side-by-side diff view.
 * @param {HTMLElement} container - Container element
 * @param {string} original - Original content
 * @param {string} redacted - Redacted content
 * @param {Object} options - Rendering options
 */
export function renderSideBySideDiff(
  container,
  original,
  redacted,
  options = {}
) {
  const { maxLines = 1000, syncScroll = true } = options;

  container.innerHTML = "";
  container.className = "diff-view diff-view--side-by-side";

  const originalLines = original.split("\n").slice(0, maxLines);
  const redactedLines = redacted.split("\n").slice(0, maxLines);
  const maxLen = Math.max(originalLines.length, redactedLines.length);

  let leftHtml = "";
  let rightHtml = "";

  for (let i = 0; i < maxLen; i++) {
    const origLine = originalLines[i] ?? "";
    const redLine = redactedLines[i] ?? "";
    const lineNum = i + 1;
    const changed = origLine !== redLine;

    if (changed) {
      const { origHtml, redHtml } = highlightInlineDiff(origLine, redLine);
      leftHtml += createDiffLineHtml(origHtml, lineNum, "original", true);
      rightHtml += createDiffLineHtml(redHtml, lineNum, "redacted", true);
    } else {
      leftHtml += createDiffLineHtml(
        escapeHtml(origLine),
        lineNum,
        "original",
        false
      );
      rightHtml += createDiffLineHtml(
        escapeHtml(redLine),
        lineNum,
        "redacted",
        false
      );
    }
  }

  // Create panes
  container.innerHTML = `
    <div class="diff-pane diff-pane--original" data-side="original">
      <div class="diff-pane-header">Original</div>
      <div class="diff-pane-content">${leftHtml}</div>
    </div>
    <div class="diff-pane diff-pane--redacted" data-side="redacted">
      <div class="diff-pane-header">Redacted</div>
      <div class="diff-pane-content">${rightHtml}</div>
    </div>
  `;

  // Sync scroll
  if (syncScroll) {
    const leftContent = container.querySelector(
      ".diff-pane--original .diff-pane-content"
    );
    const rightContent = container.querySelector(
      ".diff-pane--redacted .diff-pane-content"
    );

    if (leftContent && rightContent) {
      let syncing = false;

      leftContent.addEventListener("scroll", () => {
        if (syncing) return;
        syncing = true;
        rightContent.scrollTop = leftContent.scrollTop;
        syncing = false;
      });

      rightContent.addEventListener("scroll", () => {
        if (syncing) return;
        syncing = true;
        leftContent.scrollTop = rightContent.scrollTop;
        syncing = false;
      });
    }
  }

  // Truncation notice
  if (originalLines.length > maxLines || redactedLines.length > maxLines) {
    container.innerHTML += `
      <div class="diff-truncated">
        Showing first ${maxLines} lines
      </div>
    `;
  }
}

/**
 * Render unified diff view (single column with +/- markers).
 * @param {HTMLElement} container - Container element
 * @param {string} original - Original content
 * @param {string} redacted - Redacted content
 * @param {Object} options - Rendering options
 */
export function renderUnifiedDiff(container, original, redacted, options = {}) {
  const { maxLines = 1000, contextLines = 3 } = options;

  container.innerHTML = "";
  container.className = "diff-view diff-view--unified";

  const originalLines = original.split("\n").slice(0, maxLines);
  const redactedLines = redacted.split("\n").slice(0, maxLines);

  // Simple line-by-line comparison
  const changes = [];
  const maxLen = Math.max(originalLines.length, redactedLines.length);

  for (let i = 0; i < maxLen; i++) {
    const orig = originalLines[i] ?? null;
    const red = redactedLines[i] ?? null;

    if (orig === red) {
      changes.push({ type: "same", line: orig, num: i + 1 });
    } else {
      if (orig !== null) {
        changes.push({ type: "removed", line: orig, num: i + 1 });
      }
      if (red !== null) {
        changes.push({ type: "added", line: red, num: i + 1 });
      }
    }
  }

  // Render with context
  let html = '<div class="diff-unified-content">';

  for (let i = 0; i < changes.length; i++) {
    const change = changes[i];
    const prefix =
      change.type === "removed" ? "-" : change.type === "added" ? "+" : " ";
    const cls = `diff-unified-line diff-unified-line--${change.type}`;

    let content = escapeHtml(change.line ?? "");
    if (change.type === "added") {
      // Highlight redaction placeholders
      content = content.replace(
        /&lt;([A-Z_]+)&gt;/g,
        '<span class="redaction-placeholder">$&</span>'
      );
    }

    html += `
      <div class="${cls}">
        <span class="diff-unified-prefix">${prefix}</span>
        <span class="diff-unified-num">${change.num}</span>
        <span class="diff-unified-text">${content}</span>
      </div>
    `;
  }

  html += "</div>";
  container.innerHTML = html;
}

/**
 * Get diff statistics.
 */
export function getDiffStats(original, redacted) {
  const origLines = original.split("\n");
  const redLines = redacted.split("\n");

  let unchanged = 0;
  let changed = 0;
  let added = 0;
  let removed = 0;

  const maxLen = Math.max(origLines.length, redLines.length);

  for (let i = 0; i < maxLen; i++) {
    const orig = origLines[i];
    const red = redLines[i];

    if (orig === red) {
      unchanged++;
    } else {
      changed++;
      if (orig === undefined) added++;
      if (red === undefined) removed++;
    }
  }

  // Count redaction placeholders
  const placeholderMatches = redacted.match(/<[A-Z_]+>/g) || [];

  return {
    totalLines: maxLen,
    unchanged,
    changed,
    added,
    removed,
    redactions: placeholderMatches.length,
    placeholders: [...new Set(placeholderMatches)]
  };
}

/**
 * Render diff summary stats.
 */
export function renderDiffStats(container, stats) {
  container.innerHTML = `
    <div class="diff-stats">
      <span class="diff-stat diff-stat--total">${stats.totalLines} lines</span>
      <span class="diff-stat diff-stat--changed">${stats.changed} changed</span>
      <span class="diff-stat diff-stat--redactions">${stats.redactions} redactions</span>
    </div>
  `;
}
