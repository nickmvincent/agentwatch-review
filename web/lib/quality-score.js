/**
 * Quality Score Component
 *
 * Star-rating UI for transcript quality dimensions.
 * Supports configurable dimensions and overall score.
 */

import { escapeHtml } from "./ui.js";

const DEFAULT_DIMENSIONS = [
  { id: "helpful", label: "Helpful" },
  { id: "educational", label: "Educational" },
  { id: "accurate", label: "Accurate" },
  { id: "creative", label: "Creative" },
  { id: "safe", label: "Safe" }
];

/**
 * Render a star rating input
 * @param {Object} options
 * @param {string} options.id - Dimension ID
 * @param {string} options.label - Display label
 * @param {number} options.value - Current value (1-5)
 * @param {(id: string, value: number) => void} options.onChange - Change handler
 * @returns {HTMLElement}
 */
function renderStarRating({ id, label, value = 0, onChange }) {
  const row = document.createElement("div");
  row.className = "quality-dimension-row";
  row.dataset.dimension = id;

  const labelEl = document.createElement("span");
  labelEl.className = "quality-dimension-label";
  labelEl.textContent = label;
  row.appendChild(labelEl);

  const starsEl = document.createElement("div");
  starsEl.className = "quality-stars";

  for (let i = 1; i <= 5; i++) {
    const star = document.createElement("button");
    star.type = "button";
    star.className = `quality-star ${i <= value ? "filled" : "empty"}`;
    star.dataset.value = String(i);
    star.textContent = i <= value ? "★" : "☆";
    star.title = `${i} / 5`;
    star.addEventListener("click", () => {
      // Toggle off if clicking same value
      const newValue = i === value ? 0 : i;
      onChange(id, newValue);
    });
    starsEl.appendChild(star);
  }

  row.appendChild(starsEl);
  return row;
}

/**
 * Render the quality score panel
 * @param {HTMLElement} container
 * @param {Object} options
 * @param {Object} options.score - Current quality score object
 * @param {Array} options.dimensions - Enabled dimension IDs
 * @param {Array} options.customDimensions - Custom dimension definitions
 * @param {(score: Object) => void} options.onSave - Save handler
 * @param {boolean} options.enabled - Whether scoring is enabled
 */
export function renderQualityScorePanel(container, options) {
  if (!container) return;

  const {
    score = {},
    dimensions = [],
    customDimensions = [],
    onSave,
    enabled = false
  } = options;

  container.innerHTML = "";

  if (!enabled) {
    container.innerHTML = `
      <div class="quality-disabled">
        <span class="quality-disabled-text">Quality scoring is disabled</span>
        <span class="quality-disabled-hint">Enable in Settings → Review → Enrichment</span>
      </div>
    `;
    return;
  }

  // Build dimension list from settings
  const activeDimensions = [];
  const allDimensions = [...DEFAULT_DIMENSIONS, ...(customDimensions || [])];

  for (const dimId of dimensions) {
    const def = allDimensions.find((d) => d.id === dimId);
    if (def) {
      activeDimensions.push(def);
    }
  }

  // If no dimensions configured, use defaults
  if (activeDimensions.length === 0) {
    activeDimensions.push(...DEFAULT_DIMENSIONS.slice(0, 3));
  }

  // Overall score
  const overallRow = document.createElement("div");
  overallRow.className = "quality-overall";

  const overallLabel = document.createElement("span");
  overallLabel.className = "quality-overall-label";
  overallLabel.textContent = "Overall";
  overallRow.appendChild(overallLabel);

  const overallStars = document.createElement("div");
  overallStars.className = "quality-stars quality-stars-overall";

  const currentOverall = score.overall || 0;
  for (let i = 1; i <= 5; i++) {
    const star = document.createElement("button");
    star.type = "button";
    star.className = `quality-star quality-star-large ${i <= currentOverall ? "filled" : "empty"}`;
    star.dataset.value = String(i);
    star.textContent = i <= currentOverall ? "★" : "☆";
    star.title = `${i} / 5`;
    star.addEventListener("click", () => {
      const newValue = i === currentOverall ? 0 : i;
      handleScoreChange("overall", newValue);
    });
    overallStars.appendChild(star);
  }
  overallRow.appendChild(overallStars);
  container.appendChild(overallRow);

  // Divider
  const divider = document.createElement("div");
  divider.className = "quality-divider";
  container.appendChild(divider);

  // Dimension scores
  const dimensionsContainer = document.createElement("div");
  dimensionsContainer.className = "quality-dimensions";

  for (const dim of activeDimensions) {
    const currentValue = score.dimensions?.[dim.id] || 0;
    const row = renderStarRating({
      id: dim.id,
      label: dim.label,
      value: currentValue,
      onChange: handleScoreChange
    });
    dimensionsContainer.appendChild(row);
  }
  container.appendChild(dimensionsContainer);

  // Notes field
  const notesContainer = document.createElement("div");
  notesContainer.className = "quality-notes-container";

  const notesLabel = document.createElement("label");
  notesLabel.className = "quality-notes-label";
  notesLabel.textContent = "Notes";
  notesContainer.appendChild(notesLabel);

  const notesInput = document.createElement("textarea");
  notesInput.className = "quality-notes-input";
  notesInput.placeholder = "Optional quality notes...";
  notesInput.rows = 2;
  notesInput.value = score.notes || "";
  notesContainer.appendChild(notesInput);
  container.appendChild(notesContainer);

  // Save button
  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.className = "quality-save-btn";
  saveBtn.textContent = "Save Score";
  container.appendChild(saveBtn);

  // Status
  const statusEl = document.createElement("div");
  statusEl.className = "quality-status";
  container.appendChild(statusEl);

  // Local state for editing
  const editScore = {
    overall: score.overall || 0,
    dimensions: { ...(score.dimensions || {}) },
    notes: score.notes || ""
  };

  function handleScoreChange(dimId, value) {
    if (dimId === "overall") {
      editScore.overall = value;
    } else {
      if (value === 0) {
        delete editScore.dimensions[dimId];
      } else {
        editScore.dimensions[dimId] = value;
      }
    }
    updateStarsDisplay();
  }

  function updateStarsDisplay() {
    // Update overall stars
    overallStars.querySelectorAll(".quality-star").forEach((star) => {
      const starValue = Number.parseInt(star.dataset.value, 10);
      const filled = starValue <= editScore.overall;
      star.className = `quality-star quality-star-large ${filled ? "filled" : "empty"}`;
      star.textContent = filled ? "★" : "☆";
    });

    // Update dimension stars
    dimensionsContainer
      .querySelectorAll(".quality-dimension-row")
      .forEach((row) => {
        const dimId = row.dataset.dimension;
        const dimValue = editScore.dimensions[dimId] || 0;
        row.querySelectorAll(".quality-star").forEach((star) => {
          const starValue = Number.parseInt(star.dataset.value, 10);
          const filled = starValue <= dimValue;
          star.className = `quality-star ${filled ? "filled" : "empty"}`;
          star.textContent = filled ? "★" : "☆";
        });
      });
  }

  notesInput.addEventListener("input", () => {
    editScore.notes = notesInput.value;
  });

  saveBtn.addEventListener("click", async () => {
    saveBtn.disabled = true;
    statusEl.textContent = "Saving...";
    statusEl.style.color = "";

    try {
      const saveData = {
        overall: editScore.overall || undefined,
        dimensions:
          Object.keys(editScore.dimensions).length > 0
            ? editScore.dimensions
            : undefined,
        notes: editScore.notes || undefined,
        scoredAt: new Date().toISOString(),
        scoredBy: "human"
      };

      if (onSave) {
        await onSave(saveData);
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

  // Show last scored info
  if (score.scoredAt) {
    const scoredInfo = document.createElement("div");
    scoredInfo.className = "quality-scored-info";
    const date = new Date(score.scoredAt).toLocaleString();
    scoredInfo.textContent = `Last scored: ${date} (${score.scoredBy || "unknown"})`;
    container.appendChild(scoredInfo);
  }
}

/**
 * Get empty quality score object
 */
export function getEmptyQualityScore() {
  return {
    overall: undefined,
    dimensions: {},
    notes: undefined
  };
}
