/**
 * LLM Analysis Component
 *
 * UI for triggering and displaying LLM-powered transcript analysis.
 * Supports multiple providers (Anthropic, OpenAI) and feature selection.
 */

import { escapeHtml } from "./ui.js";

const ANALYSIS_FEATURES = [
  {
    id: "summary",
    label: "Summary",
    description: "Generate a brief summary of the transcript"
  },
  {
    id: "tags",
    label: "Tag Suggestions",
    description: "Suggest relevant tags for categorization"
  },
  {
    id: "quality",
    label: "Quality Assessment",
    description: "Assess transcript quality on multiple dimensions"
  },
  {
    id: "insights",
    label: "Key Insights",
    description: "Extract key insights and observations"
  }
];

/**
 * Render the analysis results
 * @param {Object} analysis - LlmAnalysis object
 * @returns {HTMLElement}
 */
function renderAnalysisResults(analysis) {
  const results = document.createElement("div");
  results.className = "llm-analysis-results";

  // Provider info
  const providerEl = document.createElement("div");
  providerEl.className = "llm-analysis-provider";
  providerEl.textContent = `Analyzed by ${analysis.provider} (${analysis.model})`;
  results.appendChild(providerEl);

  // Summary
  if (analysis.summary) {
    const summarySection = document.createElement("div");
    summarySection.className = "llm-analysis-section";
    summarySection.innerHTML = `
      <div class="llm-analysis-section-title">Summary</div>
      <div class="llm-analysis-section-content">${escapeHtml(analysis.summary)}</div>
    `;
    results.appendChild(summarySection);
  }

  // Key insights
  if (analysis.keyInsights?.length) {
    const insightsSection = document.createElement("div");
    insightsSection.className = "llm-analysis-section";

    const title = document.createElement("div");
    title.className = "llm-analysis-section-title";
    title.textContent = "Key Insights";
    insightsSection.appendChild(title);

    const list = document.createElement("ul");
    list.className = "llm-analysis-insights-list";
    for (const insight of analysis.keyInsights) {
      const li = document.createElement("li");
      li.textContent = insight;
      list.appendChild(li);
    }
    insightsSection.appendChild(list);
    results.appendChild(insightsSection);
  }

  // Suggested tags
  if (analysis.suggestedTags?.length) {
    const tagsSection = document.createElement("div");
    tagsSection.className = "llm-analysis-section";

    const title = document.createElement("div");
    title.className = "llm-analysis-section-title";
    title.textContent = "Suggested Tags";
    tagsSection.appendChild(title);

    const tagsContainer = document.createElement("div");
    tagsContainer.className = "llm-analysis-tags";
    for (const tag of analysis.suggestedTags) {
      const tagEl = document.createElement("span");
      tagEl.className = "llm-analysis-tag";
      tagEl.textContent = tag;
      tagsContainer.appendChild(tagEl);
    }
    tagsSection.appendChild(tagsContainer);
    results.appendChild(tagsSection);
  }

  // Quality assessment
  if (analysis.qualityAssessment) {
    const qa = analysis.qualityAssessment;
    const qualitySection = document.createElement("div");
    qualitySection.className = "llm-analysis-section";

    const title = document.createElement("div");
    title.className = "llm-analysis-section-title";
    title.textContent = "Quality Assessment";
    qualitySection.appendChild(title);

    const content = document.createElement("div");
    content.className = "llm-analysis-quality";

    if (qa.overall) {
      const overallEl = document.createElement("div");
      overallEl.className = "llm-analysis-quality-overall";
      overallEl.innerHTML = `Overall: ${"★".repeat(qa.overall)}${"☆".repeat(5 - qa.overall)}`;
      content.appendChild(overallEl);
    }

    if (qa.dimensions) {
      const dimsEl = document.createElement("div");
      dimsEl.className = "llm-analysis-quality-dims";
      for (const [dim, score] of Object.entries(qa.dimensions)) {
        if (typeof score === "number") {
          const dimRow = document.createElement("div");
          dimRow.className = "llm-analysis-quality-dim";
          dimRow.innerHTML = `<span class="llm-analysis-dim-label">${escapeHtml(dim)}:</span> ${"★".repeat(score)}${"☆".repeat(5 - score)}`;
          dimsEl.appendChild(dimRow);
        }
      }
      content.appendChild(dimsEl);
    }

    if (qa.notes) {
      const notesEl = document.createElement("div");
      notesEl.className = "llm-analysis-quality-notes";
      notesEl.textContent = qa.notes;
      content.appendChild(notesEl);
    }

    qualitySection.appendChild(content);
    results.appendChild(qualitySection);
  }

  // Risk flags
  if (analysis.riskFlags?.length) {
    const riskSection = document.createElement("div");
    riskSection.className = "llm-analysis-section llm-analysis-section-risk";

    const title = document.createElement("div");
    title.className = "llm-analysis-section-title";
    title.textContent = "⚠ Risk Flags";
    riskSection.appendChild(title);

    const list = document.createElement("ul");
    list.className = "llm-analysis-risk-list";
    for (const flag of analysis.riskFlags) {
      const li = document.createElement("li");
      li.textContent = flag;
      list.appendChild(li);
    }
    riskSection.appendChild(list);
    results.appendChild(riskSection);
  }

  // Analyzed timestamp
  const timeEl = document.createElement("div");
  timeEl.className = "llm-analysis-time";
  timeEl.textContent = `Analyzed: ${new Date(analysis.analyzedAt).toLocaleString()}`;
  results.appendChild(timeEl);

  return results;
}

/**
 * Render the LLM analysis panel
 * @param {HTMLElement} container
 * @param {Object} options
 * @param {Object} options.analysis - Existing LlmAnalysis object
 * @param {boolean} options.enabled - Whether LLM analysis is enabled
 * @param {string} options.provider - Configured provider (anthropic, openai, disabled)
 * @param {Array} options.enabledFeatures - List of enabled feature IDs
 * @param {(features: string[]) => Promise<Object>} options.onAnalyze - Analysis handler
 * @param {(analysis: Object) => void} options.onApply - Apply analysis results handler
 */
export function renderLlmAnalysisPanel(container, options) {
  if (!container) return;

  const {
    analysis = null,
    enabled = false,
    provider = "disabled",
    enabledFeatures = ["summary", "tags"],
    onAnalyze,
    onApply
  } = options;

  container.innerHTML = "";

  // Disabled state
  if (!enabled || provider === "disabled") {
    container.innerHTML = `
      <div class="llm-analysis-disabled">
        <span class="llm-analysis-disabled-text">LLM analysis is not configured</span>
        <span class="llm-analysis-disabled-hint">
          Configure an API key in Settings → Review → Enrichment
        </span>
      </div>
    `;
    return;
  }

  // Feature selection
  const featuresSection = document.createElement("div");
  featuresSection.className = "llm-analysis-features";

  const featuresLabel = document.createElement("div");
  featuresLabel.className = "llm-analysis-label";
  featuresLabel.textContent = "Analysis Features";
  featuresSection.appendChild(featuresLabel);

  const featureChecks = document.createElement("div");
  featureChecks.className = "llm-analysis-feature-list";

  const selectedFeatures = new Set(enabledFeatures);

  for (const feature of ANALYSIS_FEATURES) {
    const row = document.createElement("label");
    row.className = "llm-analysis-feature-row";

    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = selectedFeatures.has(feature.id);
    check.addEventListener("change", () => {
      if (check.checked) {
        selectedFeatures.add(feature.id);
      } else {
        selectedFeatures.delete(feature.id);
      }
    });
    row.appendChild(check);

    const labelSpan = document.createElement("span");
    labelSpan.className = "llm-analysis-feature-label";
    labelSpan.textContent = feature.label;
    labelSpan.title = feature.description;
    row.appendChild(labelSpan);

    featureChecks.appendChild(row);
  }

  featuresSection.appendChild(featureChecks);
  container.appendChild(featuresSection);

  // Provider indicator
  const providerIndicator = document.createElement("div");
  providerIndicator.className = "llm-analysis-provider-indicator";
  providerIndicator.textContent = `Provider: ${provider}`;
  container.appendChild(providerIndicator);

  // Analyze button
  const analyzeBtn = document.createElement("button");
  analyzeBtn.type = "button";
  analyzeBtn.className = "llm-analysis-btn";
  analyzeBtn.textContent = "Analyze Transcript";
  container.appendChild(analyzeBtn);

  // Status
  const statusEl = document.createElement("div");
  statusEl.className = "llm-analysis-status";
  container.appendChild(statusEl);

  // Results container
  const resultsContainer = document.createElement("div");
  resultsContainer.className = "llm-analysis-results-container";
  container.appendChild(resultsContainer);

  // Show existing analysis if present
  if (analysis) {
    resultsContainer.appendChild(renderAnalysisResults(analysis));

    // Apply button
    if (onApply) {
      const applyBtn = document.createElement("button");
      applyBtn.type = "button";
      applyBtn.className = "llm-analysis-apply-btn";
      applyBtn.textContent = "Apply to Annotation";
      applyBtn.title =
        "Apply suggested tags and quality score to the annotation";
      applyBtn.addEventListener("click", () => {
        onApply(analysis);
        statusEl.textContent = "Applied to annotation";
        statusEl.style.color = "#4a7c59";
      });
      resultsContainer.appendChild(applyBtn);
    }
  }

  // Analyze handler
  analyzeBtn.addEventListener("click", async () => {
    const features = Array.from(selectedFeatures);
    if (features.length === 0) {
      statusEl.textContent = "Select at least one feature";
      statusEl.style.color = "#b3382c";
      return;
    }

    analyzeBtn.disabled = true;
    statusEl.textContent = "Analyzing...";
    statusEl.style.color = "";
    resultsContainer.innerHTML = "";

    try {
      if (onAnalyze) {
        const result = await onAnalyze(features);

        if (result.ok && result.analysis) {
          resultsContainer.appendChild(renderAnalysisResults(result.analysis));
          statusEl.textContent = "Analysis complete";
          statusEl.style.color = "#4a7c59";

          // Add apply button
          if (onApply) {
            const applyBtn = document.createElement("button");
            applyBtn.type = "button";
            applyBtn.className = "llm-analysis-apply-btn";
            applyBtn.textContent = "Apply to Annotation";
            applyBtn.addEventListener("click", () => {
              onApply(result.analysis);
              statusEl.textContent = "Applied to annotation";
            });
            resultsContainer.appendChild(applyBtn);
          }
        } else {
          statusEl.textContent = result.error || "Analysis failed";
          statusEl.style.color = "#b3382c";
        }
      }
    } catch (err) {
      statusEl.textContent = err.message || "Analysis failed";
      statusEl.style.color = "#b3382c";
    } finally {
      analyzeBtn.disabled = false;
    }
  });
}

/**
 * Get empty analysis object
 */
export function getEmptyAnalysis() {
  return null;
}

/**
 * Check if LLM analysis is configured
 * @param {Object} settings - Enrichment settings
 * @returns {boolean}
 */
export function isLlmConfigured(settings) {
  return (
    settings?.enabled && settings?.provider && settings.provider !== "disabled"
  );
}
