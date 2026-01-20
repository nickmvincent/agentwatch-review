/**
 * Field Tree Component
 * Renders hierarchical field inspector with category indicators and selection.
 */

import { escapeHtml } from "./ui.js";

/**
 * Default field categories for common transcript fields.
 */
export const DEFAULT_FIELD_CATEGORIES = {
  // Essential - always keep
  type: "essential",
  role: "essential",
  timestamp: "essential",
  ts: "essential",

  // Recommended - usually keep
  content: "recommended",
  text: "recommended",
  message: "recommended",
  summary: "recommended",

  // Optional - conditionally strip
  model: "optional",
  usage: "optional",
  metadata: "optional",
  tool_calls: "optional",
  tool_results: "optional",
  name: "optional",

  // Strip - always strip
  id: "strip",
  parent_id: "strip",
  session_id: "strip",
  conversation_id: "strip",
  uuid: "strip",
  cache_control: "strip"
};

/**
 * Get category for a field path.
 */
export function getFieldCategory(path, customCategories = {}) {
  // Check custom categories first
  if (customCategories[path]) return customCategories[path];

  // Check default categories for the base field name
  const baseName = path.split(".").pop();
  if (DEFAULT_FIELD_CATEGORIES[baseName]) {
    return DEFAULT_FIELD_CATEGORIES[baseName];
  }

  return "optional"; // Default
}

/**
 * Build a tree structure from flat field paths.
 */
export function buildFieldTree(fields) {
  const tree = {};

  for (const field of fields) {
    const parts = field.path.split(".");
    let current = tree;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!current[part]) {
        current[part] = {
          _children: {},
          _field: null,
          _count: 0
        };
      }
      current[part]._count += field.count || 1;

      if (i === parts.length - 1) {
        current[part]._field = field;
      }

      current = current[part]._children;
    }
  }

  return tree;
}

/**
 * Flatten tree back to sorted field list with hierarchy info.
 */
export function flattenTree(tree, prefix = "", depth = 0) {
  const result = [];

  const sorted = Object.entries(tree).sort(([a], [b]) => a.localeCompare(b));

  for (const [name, node] of sorted) {
    const path = prefix ? `${prefix}.${name}` : name;
    const hasChildren = Object.keys(node._children).length > 0;

    result.push({
      name,
      path,
      depth,
      count: node._count,
      field: node._field,
      hasChildren,
      category: getFieldCategory(path)
    });

    if (hasChildren) {
      result.push(...flattenTree(node._children, path, depth + 1));
    }
  }

  return result;
}

/**
 * Render a single tree node.
 */
function createNodeHtml(node, selected, expanded, options) {
  const { showCounts = true, showCategories = true } = options;

  const indent = node.depth * 16;
  const isSelected = selected.has(node.path);
  const isExpanded = expanded.has(node.path);
  const selectedClass = isSelected ? " is-selected" : "";
  const expandedClass = isExpanded ? " is-expanded" : "";

  // Toggle icon
  const toggleIcon = node.hasChildren
    ? `<span class="field-tree-toggle">${isExpanded ? "▼" : "▶"}</span>`
    : `<span class="field-tree-toggle"></span>`;

  // Checkbox
  const checkbox = `<input type="checkbox" class="field-tree-checkbox" data-path="${escapeHtml(node.path)}" ${isSelected ? "checked" : ""}>`;

  // Name
  const nameHtml = `<span class="field-tree-name">${escapeHtml(node.name)}</span>`;

  // Category badge
  const categoryHtml = showCategories
    ? `<span class="field-tree-category field-tree-category--${node.category}">${node.category}</span>`
    : "";

  // Count
  const countHtml =
    showCounts && node.count
      ? `<span class="field-tree-count">(${node.count})</span>`
      : "";

  return `
    <div class="field-tree-node${selectedClass}${expandedClass}" data-path="${escapeHtml(node.path)}" data-depth="${node.depth}" style="padding-left: ${indent}px;">
      <div class="field-tree-header">
        ${toggleIcon}
        ${checkbox}
        ${nameHtml}
        ${categoryHtml}
        ${countHtml}
      </div>
    </div>
  `;
}

/**
 * Render field tree.
 * @param {HTMLElement} container - Container element
 * @param {Array} fields - Array of { path, count } objects
 * @param {Object} options - Rendering options
 */
export function renderFieldTree(container, fields, options = {}) {
  const {
    selected = new Set(),
    expanded = new Set(),
    onSelect = () => {},
    onToggle = () => {},
    showCounts = true,
    showCategories = true,
    filterText = ""
  } = options;

  container.innerHTML = "";
  container.className = "field-tree";

  if (!fields || fields.length === 0) {
    container.innerHTML =
      '<div class="field-tree-empty">No fields detected</div>';
    return;
  }

  // Build and flatten tree
  const tree = buildFieldTree(fields);
  let flatList = flattenTree(tree);

  // Filter if needed
  if (filterText) {
    const lower = filterText.toLowerCase();
    flatList = flatList.filter(
      (node) =>
        node.path.toLowerCase().includes(lower) ||
        node.name.toLowerCase().includes(lower)
    );
  }

  // Group by category for summary
  const byCategory = { essential: 0, recommended: 0, optional: 0, strip: 0 };
  for (const node of flatList) {
    byCategory[node.category] = (byCategory[node.category] || 0) + 1;
  }

  // Category summary
  const summaryHtml = `
    <div class="field-tree-summary">
      <span class="field-tree-category field-tree-category--essential">${byCategory.essential} essential</span>
      <span class="field-tree-category field-tree-category--recommended">${byCategory.recommended} recommended</span>
      <span class="field-tree-category field-tree-category--optional">${byCategory.optional} optional</span>
      <span class="field-tree-category field-tree-category--strip">${byCategory.strip} strip</span>
    </div>
  `;

  // Render nodes
  const nodesHtml = flatList
    .map((node) =>
      createNodeHtml(node, selected, expanded, { showCounts, showCategories })
    )
    .join("");

  container.innerHTML = `
    ${summaryHtml}
    <div class="field-tree-list">${nodesHtml}</div>
  `;

  // Event handlers
  container.querySelectorAll(".field-tree-checkbox").forEach((cb) => {
    cb.addEventListener("change", (e) => {
      const path = e.target.dataset.path;
      if (e.target.checked) {
        selected.add(path);
      } else {
        selected.delete(path);
      }
      onSelect(path, e.target.checked, selected);
    });
  });

  container.querySelectorAll(".field-tree-toggle").forEach((toggle) => {
    toggle.addEventListener("click", (e) => {
      const node = e.target.closest(".field-tree-node");
      const path = node?.dataset.path;
      if (path) {
        if (expanded.has(path)) {
          expanded.delete(path);
        } else {
          expanded.add(path);
        }
        onToggle(path, expanded.has(path), expanded);
      }
    });
  });
}

/**
 * Select all fields in a category.
 */
export function selectByCategory(fields, category, selected) {
  const tree = buildFieldTree(fields);
  const flatList = flattenTree(tree);

  for (const node of flatList) {
    if (node.category === category) {
      selected.add(node.path);
    }
  }

  return selected;
}

/**
 * Clear selection.
 */
export function clearSelection(selected) {
  selected.clear();
  return selected;
}

/**
 * Get fields to strip based on selection and category rules.
 */
export function getFieldsToStrip(fields, selected, options = {}) {
  const { stripCategories = ["strip"] } = options;

  const tree = buildFieldTree(fields);
  const flatList = flattenTree(tree);

  const toStrip = new Set();

  for (const node of flatList) {
    // Add explicitly selected
    if (selected.has(node.path)) {
      toStrip.add(node.path);
    }
    // Add by category rule
    if (stripCategories.includes(node.category)) {
      toStrip.add(node.path);
    }
  }

  return Array.from(toStrip);
}

/**
 * Render field selection controls.
 */
export function renderFieldControls(container, options = {}) {
  const { onSelectAll, onClearAll, onSelectCategory } = options;

  container.innerHTML = `
    <div class="field-controls">
      <button type="button" class="field-control-btn" data-action="select-all">Select All</button>
      <button type="button" class="field-control-btn" data-action="clear-all">Clear All</button>
      <select class="field-control-select" data-action="select-category">
        <option value="">Select by category...</option>
        <option value="strip">Select 'strip' fields</option>
        <option value="optional">Select 'optional' fields</option>
        <option value="recommended">Select 'recommended' fields</option>
        <option value="essential">Select 'essential' fields</option>
      </select>
    </div>
  `;

  container
    .querySelector('[data-action="select-all"]')
    ?.addEventListener("click", () => {
      onSelectAll?.();
    });

  container
    .querySelector('[data-action="clear-all"]')
    ?.addEventListener("click", () => {
      onClearAll?.();
    });

  container
    .querySelector('[data-action="select-category"]')
    ?.addEventListener("change", (e) => {
      const category = e.target.value;
      if (category) {
        onSelectCategory?.(category);
        e.target.value = "";
      }
    });
}
