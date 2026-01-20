export function safeJsonParse(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    return null;
  }
}

const DEFAULT_TIMEOUT_MS = 30000;

export async function fetchJson(url, options = {}) {
  const { timeout = DEFAULT_TIMEOUT_MS, ...fetchOpts } = options;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    const res = await fetch(url, { ...fetchOpts, signal: controller.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const error = data.error ?? res.statusText;
      throw new Error(error);
    }
    return data;
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error(`Request timed out after ${timeout}ms`);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

// Check if we're in standalone mode (direct API access)
const IS_STANDALONE = document.body?.dataset?.mode === "standalone";

export async function proxyRequest(options) {
  // Support both proxyRequest(url) and proxyRequest({ url, method, ... })
  const opts = typeof options === "string" ? { url: options } : options;

  // In standalone mode, make direct fetch requests
  if (IS_STANDALONE) {
    const fetchOpts = {
      method: opts.method ?? "GET",
      headers: opts.headers ?? {}
    };
    if (opts.body) {
      fetchOpts.body = opts.body;
    }
    const res = await fetch(opts.url, fetchOpts);
    const body = await res.text();
    return { status: res.status, body };
  }

  // In server mode, use proxy endpoint
  const payload = {
    url: opts.url,
    method: opts.method ?? "GET",
    headers: opts.headers ?? {},
    body: opts.body ?? ""
  };
  return fetchJson("/api/proxy", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    timeout: opts.timeout ?? DEFAULT_TIMEOUT_MS
  });
}

export function extractProxyError(response) {
  const parsed = safeJsonParse(response.body);
  return parsed?.details || parsed?.error || response.error || response.details;
}

export function formatDuration(ms) {
  if (!Number.isFinite(ms)) return "0s";
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }
  return `${seconds}s`;
}

export function formatTime(value) {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleTimeString();
}
