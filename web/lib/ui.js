export function setStatus(el, message, isError = false) {
  if (!el) return;
  el.textContent = message;
  el.style.color = isError ? "#b3382c" : "#5d6470";
}

export function formatBytes(value) {
  if (!Number.isFinite(value)) return "";
  if (value < 1024) return `${value} B`;
  const kb = value / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(1)} GB`;
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function createAutoRefresh(callback, intervalMs) {
  let timer = null;
  return function toggle(enabled) {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (!enabled) return;
    timer = setInterval(callback, intervalMs);
  };
}

export function renderMetaGrid(container, rows) {
  if (!container) return;
  container.innerHTML = "";
  rows.forEach(([label, value]) => {
    const row = document.createElement("div");
    row.className = "meta-row";
    const left = document.createElement("span");
    left.textContent = label;
    const right = document.createElement("span");
    right.textContent = value ?? "";
    row.appendChild(left);
    row.appendChild(right);
    container.appendChild(row);
  });
}

export function renderTable({
  container,
  columns,
  items,
  getRowId,
  getCell,
  emptyMessage = "No data.",
  highlightId,
  selectedId,
  onRowClick
}) {
  if (!container) return;
  container.innerHTML = "";
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  columns.forEach((column) => {
    const cell = document.createElement("th");
    cell.textContent = column.label;
    headRow.appendChild(cell);
  });
  head.appendChild(headRow);
  container.appendChild(head);

  const body = document.createElement("tbody");
  if (!items.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = columns.length;
    cell.textContent = emptyMessage;
    row.appendChild(cell);
    body.appendChild(row);
  } else {
    items.forEach((item) => {
      const row = document.createElement("tr");
      const rowId = getRowId ? getRowId(item) : "";
      if (rowId) row.dataset.id = rowId;
      columns.forEach((column) => {
        const cell = document.createElement("td");
        const result = getCell(item, column);
        if (result && typeof result === "object" && !Array.isArray(result)) {
          const element = result.element;
          if (element instanceof Node) {
            cell.appendChild(element);
          } else if (result.text !== undefined) {
            cell.textContent = result.text;
          }
          if (result.title) cell.title = result.title;
          if (result.className) cell.classList.add(result.className);
        } else {
          cell.textContent = result ?? "";
        }
        row.appendChild(cell);
      });
      // Highlight by highlightId or selectedId
      const effectiveHighlightId = selectedId ?? highlightId;
      if (effectiveHighlightId && rowId && rowId === effectiveHighlightId) {
        row.style.background = "rgba(31, 91, 143, 0.12)";
      }
      // Make row clickable if onRowClick is provided
      if (onRowClick) {
        row.style.cursor = "pointer";
        row.addEventListener("click", () => onRowClick(item));
      }
      body.appendChild(row);
    });
  }
  container.appendChild(body);
}
