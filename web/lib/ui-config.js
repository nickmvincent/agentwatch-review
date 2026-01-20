import { safeJsonParse } from "./api.js";

const DEFAULT_PORTS = {
  scanner: 8701,
  hooks: 8702,
  runs: 8703,
  tailer: 8720,
  web: 8705,
  metaVisualizer: 8721,
  events: 8706,
  agentwatchSettings: 8707,
  launcher: 8708,
  review: 8710,
  bridges: 8714,
  index: 8715,
  content: 8718,
  writer: 8719
  // parser (8717) removed - functionality merged into index service
};

const DEFAULT_LOG_FILES = [
  "scanner.jsonl",
  "hooks.jsonl",
  "runs.jsonl",
  "runs-output.jsonl",
  "tailer.jsonl",
  "events.jsonl",
  "review.jsonl",
  "hooks-responder.jsonl",
  "agentwatch-settings.jsonl",
  "launcher.jsonl",
  "bridges.jsonl",
  "index.jsonl",
  "content.jsonl",
  "writer.jsonl",
  "meta-visualizer.jsonl"
  // parser.jsonl removed - service deprecated
];

const DEFAULT_HOOK_EVENTS = [
  "session-start",
  "session-end",
  "pre-tool-use",
  "post-tool-use",
  "notification",
  "permission-request",
  "user-prompt-submit",
  "stop",
  "subagent-stop",
  "pre-compact"
];

function buildServiceBase(origin, port) {
  const url = new URL(origin);
  url.port = String(port);
  return url.origin;
}

function buildServices(origin, ports) {
  // Derive services from ports - single source of truth
  return Object.fromEntries(
    Object.entries(ports).map(([name, port]) => [
      name,
      { baseUrl: buildServiceBase(origin, port) }
    ])
  );
}

function buildFallbackConfig() {
  const origin = globalThis?.location?.origin ?? "http://localhost";
  const services = buildServices(origin, DEFAULT_PORTS);
  const wsUrl = buildWebSocketUrl(services.events.baseUrl, "/ws");
  return {
    ok: false,
    origin,
    ports: DEFAULT_PORTS,
    services,
    wsUrl,
    logFiles: DEFAULT_LOG_FILES,
    hookEvents: DEFAULT_HOOK_EVENTS
  };
}

function buildWebSocketUrl(baseUrl, path, query) {
  const url = new URL(baseUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = path;
  if (query) {
    url.search = new URLSearchParams(query).toString();
  }
  return url.toString();
}

let cachedConfig = null;
let inflight = null;

export async function getUiConfig() {
  if (cachedConfig) return cachedConfig;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const res = await fetch("/api/ui-config", { method: "GET" });
      const raw = await res.text();
      const parsed = safeJsonParse(raw);
      if (!res.ok || !parsed) {
        throw new Error("ui_config_failed");
      }
      cachedConfig = {
        ...buildFallbackConfig(),
        ...parsed,
        ok: parsed.ok === true
      };
      return cachedConfig;
    } catch (error) {
      cachedConfig = buildFallbackConfig();
      return cachedConfig;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export function getServiceBase(config, id) {
  return config?.services?.[id]?.baseUrl ?? "";
}

export function getHookEvents(config) {
  const events = config?.hookEvents;
  if (Array.isArray(events)) return events;
  return DEFAULT_HOOK_EVENTS;
}

export function getLogFiles(config) {
  const files = config?.logFiles;
  if (Array.isArray(files)) return files;
  return DEFAULT_LOG_FILES;
}

export function getEventsWsUrl(config) {
  if (config?.wsUrl) return config.wsUrl;
  const baseUrl = getServiceBase(config, "events");
  if (!baseUrl) return "";
  return buildWebSocketUrl(baseUrl, "/ws");
}

export function buildServiceWsUrl(config, serviceId, path, query) {
  const baseUrl = getServiceBase(config, serviceId);
  if (!baseUrl) return "";
  return buildWebSocketUrl(baseUrl, path, query);
}
