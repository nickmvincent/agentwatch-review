/**
 * Share Checklist Component
 *
 * Step-by-step workflow for transcript sharing preparation.
 * Tracks: risk scan → redaction → review → approval
 */

import { escapeHtml } from "./ui.js";

const CHECKLIST_STEPS = [
  {
    id: "riskScanned",
    label: "Risk Scanned",
    description: "Scan transcript for sensitive patterns",
    icon: "🔍",
    action: "Scan Now"
  },
  {
    id: "redactionApplied",
    label: "Redaction Applied",
    description: "Apply redaction profile to sensitive content",
    icon: "✂️",
    action: "Apply Redaction"
  },
  {
    id: "humanReviewed",
    label: "Human Reviewed",
    description: "Manual review of redacted transcript",
    icon: "👁",
    action: "Mark Reviewed"
  },
  {
    id: "approved",
    label: "Approved for Sharing",
    description: "Final approval for external sharing",
    icon: "✓",
    action: "Approve"
  }
];

/**
 * Render a single checklist step
 * @param {Object} step - Step definition
 * @param {Object} checklist - Current checklist state
 * @param {(stepId: string) => void} onAction - Action handler
 * @returns {HTMLElement}
 */
function renderChecklistStep(step, checklist, onAction) {
  const row = document.createElement("div");
  row.className = "checklist-step";
  row.dataset.step = step.id;

  const isComplete = checklist[step.id] === true;
  if (isComplete) {
    row.classList.add("checklist-step-complete");
  }

  // Icon
  const iconEl = document.createElement("span");
  iconEl.className = "checklist-step-icon";
  iconEl.textContent = isComplete ? "✓" : step.icon;
  row.appendChild(iconEl);

  // Content
  const contentEl = document.createElement("div");
  contentEl.className = "checklist-step-content";

  const labelEl = document.createElement("div");
  labelEl.className = "checklist-step-label";
  labelEl.textContent = step.label;
  contentEl.appendChild(labelEl);

  const descEl = document.createElement("div");
  descEl.className = "checklist-step-desc";
  descEl.textContent = step.description;
  contentEl.appendChild(descEl);

  // Show completion time if complete
  const atKey = `${step.id}At`;
  if (isComplete && checklist[atKey]) {
    const timeEl = document.createElement("div");
    timeEl.className = "checklist-step-time";
    timeEl.textContent = new Date(checklist[atKey]).toLocaleString();
    contentEl.appendChild(timeEl);
  }

  // Show reviewer if applicable
  if (step.id === "humanReviewed" && isComplete && checklist.reviewedBy) {
    const byEl = document.createElement("div");
    byEl.className = "checklist-step-by";
    byEl.textContent = `By: ${checklist.reviewedBy}`;
    contentEl.appendChild(byEl);
  }

  row.appendChild(contentEl);

  // Action button
  if (!isComplete) {
    const actionBtn = document.createElement("button");
    actionBtn.type = "button";
    actionBtn.className = "checklist-step-action";
    actionBtn.textContent = step.action;
    actionBtn.addEventListener("click", () => onAction(step.id));
    row.appendChild(actionBtn);
  } else {
    // Undo button for completed steps
    const undoBtn = document.createElement("button");
    undoBtn.type = "button";
    undoBtn.className = "checklist-step-undo";
    undoBtn.textContent = "Undo";
    undoBtn.title = "Mark as incomplete";
    undoBtn.addEventListener("click", () => onAction(step.id, false));
    row.appendChild(undoBtn);
  }

  return row;
}

/**
 * Render the share checklist panel
 * @param {HTMLElement} container
 * @param {Object} options
 * @param {Object} options.checklist - ShareChecklist object
 * @param {boolean} options.enabled - Whether checklist is enabled
 * @param {boolean} options.requireAllSteps - Whether all steps are required for export
 * @param {(stepId: string, value: boolean) => Promise<void>} options.onStepChange - Step change handler
 * @param {() => void} options.onRiskScan - Handler for risk scan action
 * @param {() => void} options.onApplyRedaction - Handler for apply redaction action
 */
export function renderShareChecklistPanel(container, options) {
  if (!container) return;

  const {
    checklist = {},
    enabled = true,
    requireAllSteps = false,
    onStepChange,
    onRiskScan,
    onApplyRedaction
  } = options;

  container.innerHTML = "";

  if (!enabled) {
    container.innerHTML = `
      <div class="checklist-disabled">
        <span class="checklist-disabled-text">Share checklist is disabled</span>
        <span class="checklist-disabled-hint">Enable in Settings → Review → Enrichment</span>
      </div>
    `;
    return;
  }

  // Header with progress
  const header = document.createElement("div");
  header.className = "checklist-header";

  const completedSteps = CHECKLIST_STEPS.filter(
    (s) => checklist[s.id] === true
  ).length;
  const totalSteps = CHECKLIST_STEPS.length;
  const allComplete = completedSteps === totalSteps;

  const progressEl = document.createElement("div");
  progressEl.className = "checklist-progress";
  progressEl.innerHTML = `
    <span class="checklist-progress-text">${completedSteps} / ${totalSteps} complete</span>
    <div class="checklist-progress-bar">
      <div class="checklist-progress-fill" style="width: ${(completedSteps / totalSteps) * 100}%"></div>
    </div>
  `;
  header.appendChild(progressEl);

  if (requireAllSteps && !allComplete) {
    const warningEl = document.createElement("div");
    warningEl.className = "checklist-warning";
    warningEl.textContent = "⚠ All steps required before export";
    header.appendChild(warningEl);
  }

  container.appendChild(header);

  // Steps
  const stepsContainer = document.createElement("div");
  stepsContainer.className = "checklist-steps";

  for (const step of CHECKLIST_STEPS) {
    const stepEl = renderChecklistStep(
      step,
      checklist,
      async (stepId, value = true) => {
        // Handle special actions
        if (stepId === "riskScanned" && value && onRiskScan) {
          await onRiskScan();
        } else if (stepId === "redactionApplied" && value && onApplyRedaction) {
          await onApplyRedaction();
        }

        // Update step state
        if (onStepChange) {
          await onStepChange(stepId, value);
        }
      }
    );
    stepsContainer.appendChild(stepEl);
  }

  container.appendChild(stepsContainer);

  // Additional info
  if (checklist.notes) {
    const notesEl = document.createElement("div");
    notesEl.className = "checklist-notes";
    notesEl.innerHTML = `<strong>Notes:</strong> ${escapeHtml(checklist.notes)}`;
    container.appendChild(notesEl);
  }

  // Risk level indicator
  if (checklist.riskLevel) {
    const riskEl = document.createElement("div");
    riskEl.className = `checklist-risk checklist-risk-${checklist.riskLevel}`;
    riskEl.textContent = `Risk level: ${checklist.riskLevel.toUpperCase()}`;
    container.appendChild(riskEl);
  }

  // Redaction info
  if (checklist.redactionApplied && checklist.redactionCount !== undefined) {
    const redactionEl = document.createElement("div");
    redactionEl.className = "checklist-redaction-info";
    redactionEl.textContent = `${checklist.redactionCount} items redacted`;
    if (checklist.redactionProfile) {
      redactionEl.textContent += ` (profile: ${checklist.redactionProfile})`;
    }
    container.appendChild(redactionEl);
  }

  // Status
  const statusEl = document.createElement("div");
  statusEl.className = "checklist-status";
  if (allComplete) {
    statusEl.innerHTML =
      '<span class="checklist-ready">✓ Ready for sharing</span>';
  } else if (requireAllSteps) {
    statusEl.innerHTML =
      '<span class="checklist-pending">Complete all steps to enable export</span>';
  }
  container.appendChild(statusEl);
}

/**
 * Check if checklist allows export
 * @param {Object} checklist - ShareChecklist object
 * @param {boolean} requireAllSteps - Whether all steps are required
 * @returns {boolean}
 */
export function isChecklistComplete(checklist, requireAllSteps = false) {
  if (!requireAllSteps) return true;

  return CHECKLIST_STEPS.every((step) => checklist[step.id] === true);
}

/**
 * Get empty checklist object
 */
export function getEmptyChecklist() {
  return {
    riskScanned: false,
    riskScannedAt: undefined,
    riskLevel: undefined,
    redactionApplied: false,
    redactionAppliedAt: undefined,
    redactionProfile: undefined,
    redactionCount: undefined,
    humanReviewed: false,
    reviewedBy: undefined,
    reviewedAt: undefined,
    approved: false,
    approvedAt: undefined,
    approvedBy: undefined,
    notes: undefined
  };
}

/**
 * Get step completion status for UI
 */
export function getChecklistStatus(checklist) {
  const steps = CHECKLIST_STEPS.map((step) => ({
    id: step.id,
    label: step.label,
    complete: checklist[step.id] === true
  }));

  const completed = steps.filter((s) => s.complete).length;
  const total = steps.length;

  return {
    steps,
    completed,
    total,
    allComplete: completed === total,
    percentComplete: Math.round((completed / total) * 100)
  };
}
