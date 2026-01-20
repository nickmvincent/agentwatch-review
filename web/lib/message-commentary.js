/**
 * Message Commentary Component
 *
 * Per-message annotation UI for structured feedback.
 * Supports highlights, inline notes, and tags.
 */

import { escapeHtml } from "./ui.js";

/**
 * Render a single message comment indicator
 * @param {Object} comment - Message commentary object
 * @returns {HTMLElement}
 */
function renderCommentBadge(comment) {
  const badge = document.createElement("span");
  badge.className = "commentary-badge";

  const parts = [];
  if (comment.highlight) parts.push("★");
  if (comment.note) parts.push("📝");
  if (comment.flagged) parts.push("⚠");
  if (comment.tags?.length) parts.push(`🏷${comment.tags.length}`);

  badge.textContent = parts.join(" ") || "💬";
  badge.title = comment.note || "Click to edit";

  return badge;
}

/**
 * Render the commentary edit form for a message
 * @param {Object} options
 * @param {number} options.messageIndex - Message index
 * @param {Object} options.comment - Existing comment object
 * @param {(comment: Object) => void} options.onSave - Save handler
 * @param {() => void} options.onCancel - Cancel handler
 * @returns {HTMLElement}
 */
function renderCommentForm({ messageIndex, comment = {}, onSave, onCancel }) {
  const form = document.createElement("div");
  form.className = "commentary-form";

  // Highlight toggle
  const highlightRow = document.createElement("label");
  highlightRow.className = "commentary-form-row";
  const highlightCheck = document.createElement("input");
  highlightCheck.type = "checkbox";
  highlightCheck.checked = comment.highlight || false;
  highlightRow.appendChild(highlightCheck);
  highlightRow.appendChild(document.createTextNode(" Highlight this message"));
  form.appendChild(highlightRow);

  // Flag toggle
  const flagRow = document.createElement("label");
  flagRow.className = "commentary-form-row";
  const flagCheck = document.createElement("input");
  flagCheck.type = "checkbox";
  flagCheck.checked = comment.flagged || false;
  flagRow.appendChild(flagCheck);
  flagRow.appendChild(document.createTextNode(" Flag for review"));
  form.appendChild(flagRow);

  // Flag reason (conditional)
  const flagReasonInput = document.createElement("input");
  flagReasonInput.type = "text";
  flagReasonInput.className = "commentary-form-input";
  flagReasonInput.placeholder = "Reason for flagging...";
  flagReasonInput.value = comment.flagReason || "";
  flagReasonInput.style.display = flagCheck.checked ? "block" : "none";
  form.appendChild(flagReasonInput);

  flagCheck.addEventListener("change", () => {
    flagReasonInput.style.display = flagCheck.checked ? "block" : "none";
  });

  // Note
  const noteLabel = document.createElement("label");
  noteLabel.className = "commentary-form-label";
  noteLabel.textContent = "Note";
  form.appendChild(noteLabel);

  const noteInput = document.createElement("textarea");
  noteInput.className = "commentary-form-textarea";
  noteInput.placeholder = "Add a note about this message...";
  noteInput.rows = 2;
  noteInput.value = comment.note || "";
  form.appendChild(noteInput);

  // Tags
  const tagsLabel = document.createElement("label");
  tagsLabel.className = "commentary-form-label";
  tagsLabel.textContent = "Tags";
  form.appendChild(tagsLabel);

  const tagsInput = document.createElement("input");
  tagsInput.type = "text";
  tagsInput.className = "commentary-form-input";
  tagsInput.placeholder = "Comma-separated tags...";
  tagsInput.value = (comment.tags || []).join(", ");
  form.appendChild(tagsInput);

  // Buttons
  const buttons = document.createElement("div");
  buttons.className = "commentary-form-buttons";

  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.className = "commentary-form-btn commentary-form-btn-save";
  saveBtn.textContent = "Save";
  saveBtn.addEventListener("click", () => {
    const tags = tagsInput.value
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    const newComment = {
      messageIndex,
      highlight: highlightCheck.checked || undefined,
      note: noteInput.value.trim() || undefined,
      tags: tags.length > 0 ? tags : undefined,
      flagged: flagCheck.checked || undefined,
      flagReason:
        flagCheck.checked && flagReasonInput.value.trim()
          ? flagReasonInput.value.trim()
          : undefined
    };

    onSave(newComment);
  });
  buttons.appendChild(saveBtn);

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "commentary-form-btn commentary-form-btn-cancel";
  cancelBtn.textContent = "Cancel";
  cancelBtn.addEventListener("click", onCancel);
  buttons.appendChild(cancelBtn);

  form.appendChild(buttons);
  return form;
}

/**
 * Render the commentary summary panel
 * @param {HTMLElement} container
 * @param {Object} options
 * @param {Object} options.commentary - StructuredCommentary object
 * @param {boolean} options.enabled - Whether commentary is enabled
 * @param {(commentary: Object) => void} options.onSave - Save handler
 */
export function renderCommentaryPanel(container, options) {
  if (!container) return;

  const { commentary = {}, enabled = false, onSave } = options;

  container.innerHTML = "";

  if (!enabled) {
    container.innerHTML = `
      <div class="commentary-disabled">
        <span class="commentary-disabled-text">Structured commentary is disabled</span>
        <span class="commentary-disabled-hint">Enable in Settings → Review → Enrichment</span>
      </div>
    `;
    return;
  }

  // Summary field
  const summaryContainer = document.createElement("div");
  summaryContainer.className = "commentary-summary-container";

  const summaryLabel = document.createElement("label");
  summaryLabel.className = "commentary-label";
  summaryLabel.textContent = "Summary";
  summaryContainer.appendChild(summaryLabel);

  const summaryInput = document.createElement("textarea");
  summaryInput.className = "commentary-summary-input";
  summaryInput.placeholder = "Brief summary of the transcript...";
  summaryInput.rows = 2;
  summaryInput.value = commentary.summary || "";
  summaryContainer.appendChild(summaryInput);

  container.appendChild(summaryContainer);

  // Key insights
  const insightsContainer = document.createElement("div");
  insightsContainer.className = "commentary-insights-container";

  const insightsLabel = document.createElement("label");
  insightsLabel.className = "commentary-label";
  insightsLabel.textContent = "Key Insights";
  insightsContainer.appendChild(insightsLabel);

  const insightsInput = document.createElement("textarea");
  insightsInput.className = "commentary-insights-input";
  insightsInput.placeholder = "Key observations (one per line)...";
  insightsInput.rows = 3;
  insightsInput.value = (commentary.keyInsights || []).join("\n");
  insightsContainer.appendChild(insightsInput);

  container.appendChild(insightsContainer);

  // Suggested tags
  const tagsContainer = document.createElement("div");
  tagsContainer.className = "commentary-tags-container";

  const tagsLabel = document.createElement("label");
  tagsLabel.className = "commentary-label";
  tagsLabel.textContent = "Suggested Tags";
  tagsContainer.appendChild(tagsLabel);

  const tagsInput = document.createElement("input");
  tagsInput.type = "text";
  tagsInput.className = "commentary-tags-input";
  tagsInput.placeholder = "Comma-separated suggested tags...";
  tagsInput.value = (commentary.suggestedTags || []).join(", ");
  tagsContainer.appendChild(tagsInput);

  container.appendChild(tagsContainer);

  // Message comments summary
  const messageComments = commentary.messageComments || [];
  if (messageComments.length > 0) {
    const commentsSection = document.createElement("div");
    commentsSection.className = "commentary-messages-section";

    const commentsLabel = document.createElement("div");
    commentsLabel.className = "commentary-label";
    commentsLabel.textContent = `Message Comments (${messageComments.length})`;
    commentsSection.appendChild(commentsLabel);

    const commentsList = document.createElement("div");
    commentsList.className = "commentary-messages-list";

    for (const mc of messageComments.slice(0, 10)) {
      const item = document.createElement("div");
      item.className = "commentary-message-item";

      const badge = renderCommentBadge(mc);
      item.appendChild(badge);

      const indexSpan = document.createElement("span");
      indexSpan.className = "commentary-message-index";
      indexSpan.textContent = `Message #${mc.messageIndex + 1}`;
      item.appendChild(indexSpan);

      if (mc.note) {
        const noteSpan = document.createElement("span");
        noteSpan.className = "commentary-message-note";
        noteSpan.textContent =
          mc.note.slice(0, 50) + (mc.note.length > 50 ? "..." : "");
        item.appendChild(noteSpan);
      }

      commentsList.appendChild(item);
    }

    if (messageComments.length > 10) {
      const more = document.createElement("div");
      more.className = "commentary-messages-more";
      more.textContent = `+ ${messageComments.length - 10} more`;
      commentsList.appendChild(more);
    }

    commentsSection.appendChild(commentsList);
    container.appendChild(commentsSection);
  }

  // Save button
  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.className = "commentary-save-btn";
  saveBtn.textContent = "Save Commentary";
  container.appendChild(saveBtn);

  // Status
  const statusEl = document.createElement("div");
  statusEl.className = "commentary-status";
  container.appendChild(statusEl);

  saveBtn.addEventListener("click", async () => {
    saveBtn.disabled = true;
    statusEl.textContent = "Saving...";
    statusEl.style.color = "";

    try {
      const keyInsights = insightsInput.value
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);

      const suggestedTags = tagsInput.value
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);

      const newCommentary = {
        summary: summaryInput.value.trim() || undefined,
        keyInsights: keyInsights.length > 0 ? keyInsights : undefined,
        suggestedTags: suggestedTags.length > 0 ? suggestedTags : undefined,
        messageComments: messageComments, // Preserve existing message comments
        updatedAt: new Date().toISOString()
      };

      if (onSave) {
        await onSave(newCommentary);
      }
      statusEl.textContent = "Saved";
      statusEl.style.color = "#4a7c59";
    } catch (err) {
      statusEl.textContent = "Failed to save";
      statusEl.style.color = "#b3382c";
    } finally {
      saveBtn.disabled = false;
    }
  });

  // Updated at info
  if (commentary.updatedAt) {
    const updatedInfo = document.createElement("div");
    updatedInfo.className = "commentary-updated-info";
    updatedInfo.textContent = `Last updated: ${new Date(commentary.updatedAt).toLocaleString()}`;
    container.appendChild(updatedInfo);
  }
}

/**
 * Attach click handlers to message bubbles for inline commentary
 * @param {HTMLElement} container - Container with message bubbles
 * @param {Object} options
 * @param {Object} options.commentary - Current commentary object
 * @param {(messageIndex: number, comment: Object) => void} options.onMessageComment - Handler for message comment save
 * @param {boolean} options.enabled - Whether inline notes are enabled
 */
export function attachMessageCommentHandlers(container, options) {
  if (!container || !options.enabled) return;

  const { commentary = {}, onMessageComment } = options;
  const messageComments = commentary.messageComments || [];

  // Find all message bubbles
  const bubbles = container.querySelectorAll(".chat-bubble, .fulldata-entry");

  bubbles.forEach((bubble, index) => {
    // Add existing comment indicators
    const existingComment = messageComments.find(
      (c) => c.messageIndex === index
    );

    // Add click handler
    const commentBtn = document.createElement("button");
    commentBtn.type = "button";
    commentBtn.className = "message-comment-btn";
    commentBtn.title = "Add comment";
    commentBtn.textContent = existingComment
      ? renderCommentBadge(existingComment).textContent
      : "+";

    commentBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      showMessageCommentPopover(
        bubble,
        index,
        existingComment,
        onMessageComment
      );
    });

    // Position the button
    bubble.style.position = "relative";
    bubble.appendChild(commentBtn);

    // Highlight if marked
    if (existingComment?.highlight) {
      bubble.classList.add("message-highlighted");
    }
    if (existingComment?.flagged) {
      bubble.classList.add("message-flagged");
    }
  });
}

/**
 * Show comment popover for a message
 */
function showMessageCommentPopover(
  bubble,
  messageIndex,
  existingComment,
  onSave
) {
  // Remove any existing popover
  const existing = document.querySelector(".message-comment-popover");
  if (existing) existing.remove();

  const popover = document.createElement("div");
  popover.className = "message-comment-popover";

  const form = renderCommentForm({
    messageIndex,
    comment: existingComment || {},
    onSave: (comment) => {
      onSave(messageIndex, comment);
      popover.remove();
    },
    onCancel: () => {
      popover.remove();
    }
  });

  popover.appendChild(form);
  bubble.appendChild(popover);
}

/**
 * Get empty commentary object
 */
export function getEmptyCommentary() {
  return {
    summary: undefined,
    keyInsights: [],
    messageComments: [],
    suggestedTags: [],
    updatedAt: undefined
  };
}
