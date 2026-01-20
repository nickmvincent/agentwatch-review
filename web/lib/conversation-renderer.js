/**
 * Conversation Renderer
 * Renders transcript entries as a chat-style conversation with bubbles.
 */

import { escapeHtml } from "./ui.js";

/**
 * Extract displayable content from a transcript entry.
 * Handles various content formats including nested Claude structures.
 */
export function extractContent(entry) {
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

  // Array content (Claude format with text blocks)
  if (Array.isArray(entry.content)) {
    return entry.content
      .map((item) => {
        if (typeof item === "string") return item;
        if (item?.text) return item.text;
        if (item?.type === "tool_use")
          return `[Tool: ${item.name || "unknown"}]`;
        if (item?.type === "tool_result")
          return `[Result: ${String(item.content || "").slice(0, 100)}]`;
        if (item?.type) return `[${item.type}]`;
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }

  // Summary entry
  if (entry.summary) return entry.summary;

  // Fallback - don't dump huge JSON, indicate complex content
  const keys = Object.keys(entry);
  if (keys.length > 3) {
    return `[Complex entry with ${keys.length} fields]`;
  }
  return JSON.stringify(entry).slice(0, 300);
}

/**
 * Determine the role/type of an entry for styling.
 * Handles nested message structures.
 */
export function getEntryRole(entry) {
  // Direct role field
  if (entry.role) return entry.role;

  // Nested message.role (Claude transcript format)
  if (entry.message?.role) return entry.message.role;

  // Type field mappings
  if (entry.type === "user" || entry.type === "human") return "user";
  if (entry.type === "assistant" || entry.type === "ai") return "assistant";
  if (entry.type === "system") return "system";
  if (entry.type === "tool_use" || entry.type === "tool_call") return "tool";
  if (entry.type === "tool_result") return "tool-result";
  if (entry.type === "summary") return "summary";

  return entry.type || "unknown";
}

/**
 * Format a timestamp for display.
 */
export function formatTimestamp(ts) {
  if (!ts) return "";
  const date = typeof ts === "number" ? new Date(ts * 1000) : new Date(ts);
  if (isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}

/**
 * Create a tool calls section (collapsible).
 */
function createToolCallsHtml(toolCalls) {
  if (!toolCalls || !Array.isArray(toolCalls) || toolCalls.length === 0)
    return "";

  const items = toolCalls.map((tc) => {
    const name = tc.name || tc.function?.name || "unknown";
    const args = tc.arguments || tc.function?.arguments || tc.input || {};
    const argsStr =
      typeof args === "string" ? args : JSON.stringify(args, null, 2);
    return `
      <div class="tool-call-item">
        <div class="tool-call-name">${escapeHtml(name)}</div>
        <pre class="tool-call-args">${escapeHtml(argsStr.slice(0, 500))}</pre>
      </div>
    `;
  });

  return `
    <details class="tool-calls-section">
      <summary class="tool-calls-header">${toolCalls.length} tool call${toolCalls.length > 1 ? "s" : ""}</summary>
      <div class="tool-calls-body">${items.join("")}</div>
    </details>
  `;
}

/**
 * Create a single message bubble.
 */
function createBubbleHtml(entry, options = {}) {
  const {
    showTimestamps = false,
    showToolCalls = true,
    redacted = false
  } = options;

  const role = getEntryRole(entry);
  const content = extractContent(entry);
  const timestamp = entry.timestamp || entry.ts;

  // Role display name
  const roleDisplay =
    {
      user: "User",
      human: "User",
      assistant: "Assistant",
      ai: "Assistant",
      system: "System",
      tool: "Tool",
      "tool-result": "Result",
      summary: "Summary"
    }[role] || role;

  // Build bubble HTML
  let html = `<div class="chat-bubble chat-bubble--${role}">`;
  html += `<div class="chat-bubble-role">${escapeHtml(roleDisplay)}</div>`;

  // Content with redaction highlights
  const contentHtml = redacted
    ? highlightRedactions(escapeHtml(content))
    : escapeHtml(content);
  html += `<div class="chat-bubble-content">${contentHtml}</div>`;

  // Tool calls
  if (showToolCalls && entry.tool_calls) {
    html += createToolCallsHtml(entry.tool_calls);
  }

  // Timestamp
  if (showTimestamps && timestamp) {
    html += `<div class="chat-bubble-timestamp">${formatTimestamp(timestamp)}</div>`;
  }

  html += "</div>";
  return html;
}

/**
 * Highlight redaction placeholders in content.
 */
function highlightRedactions(html) {
  return html.replace(
    /&lt;([A-Z_]+)&gt;/g,
    '<span class="redaction-placeholder">$&</span>'
  );
}

/**
 * Render a list of transcript entries as a conversation.
 * @param {HTMLElement} container - Container element to render into
 * @param {Array} entries - Transcript entries (parsed JSONL)
 * @param {Object} options - Rendering options
 */
export function renderConversation(container, entries, options = {}) {
  const {
    showTimestamps = false,
    showToolCalls = true,
    showSystemMessages = true,
    redacted = false,
    maxEntries = 500
  } = options;

  container.innerHTML = "";
  container.className = "conversation-view";

  if (!entries || entries.length === 0) {
    container.innerHTML =
      '<div class="conversation-empty">No messages to display</div>';
    return;
  }

  // Filter entries
  let filtered = entries;
  if (!showSystemMessages) {
    filtered = filtered.filter((e) => getEntryRole(e) !== "system");
  }

  // Limit for performance
  const limited = filtered.slice(0, maxEntries);
  const truncated = filtered.length > maxEntries;

  // Render bubbles
  const bubblesHtml = limited
    .map((entry) =>
      createBubbleHtml(entry, { showTimestamps, showToolCalls, redacted })
    )
    .join("");

  container.innerHTML = bubblesHtml;

  if (truncated) {
    container.innerHTML += `
      <div class="conversation-truncated">
        Showing ${maxEntries} of ${filtered.length} messages
      </div>
    `;
  }
}

/**
 * Parse JSONL string into entries array.
 */
export function parseJsonLines(raw) {
  const entries = [];
  const lines = raw.split("\n").filter((line) => line.trim());
  for (const line of lines) {
    try {
      entries.push(JSON.parse(line));
    } catch {
      // Skip invalid lines
    }
  }
  return entries;
}

/**
 * Get conversation statistics.
 */
export function getConversationStats(entries) {
  const stats = {
    total: entries.length,
    byRole: {},
    toolCalls: 0,
    hasTimestamps: false,
    startTime: null,
    endTime: null
  };

  for (const entry of entries) {
    const role = getEntryRole(entry);
    stats.byRole[role] = (stats.byRole[role] || 0) + 1;

    if (entry.tool_calls) {
      stats.toolCalls += entry.tool_calls.length;
    }

    const ts = entry.timestamp || entry.ts;
    if (ts) {
      stats.hasTimestamps = true;
      const time = typeof ts === "number" ? ts * 1000 : new Date(ts).getTime();
      if (!stats.startTime || time < stats.startTime) stats.startTime = time;
      if (!stats.endTime || time > stats.endTime) stats.endTime = time;
    }
  }

  return stats;
}
