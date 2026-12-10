import { TrafficEvent } from "../types";

export interface CurlEntryInput {
  method: string;
  path: string;
  query?: string | null;
  request_headers?: Record<string, string> | null;
  headers?: Record<string, string> | null;
  content_type?: string | null;
  idempotency_key?: string | null;
  request_body?: unknown;
  body?: unknown;
}

const SKIPPED_HEADERS = new Set([
  "host",
  "content-length",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "te",
  "trailer",
  "upgrade",
  "proxy-connection",
  "proxy-authenticate",
  "proxy-authorization",
  "accept-encoding",
  "cache-control",
  "date",
  "server",
  "etag",
  "vary",
  "x-sepbox-mode",
  "x-sepbox-chaos-injected",
  "x-idempotency-replayed",
  "access-control-allow-origin",
  "access-control-allow-credentials",
  "access-control-allow-headers",
  "access-control-allow-methods",
  "access-control-expose-headers",
]);

/**
 * Escapes a string for safe inclusion inside POSIX single quotes (`'...'`).
 * Any embedded single quote is encoded as `'\''`.
 */
export function shellEscapeSingleQuoted(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function resolveTargetUrl(
  engineBaseUrl: string,
  path: string,
  query?: string | null
): string {
  const cleanBase = engineBaseUrl.trim().replace(/\/+$/, "");
  const cleanPath = path.trim();
  const isAbsolute = /^https?:\/\//i.test(cleanPath);
  const normalizedPath = cleanPath
    ? cleanPath.startsWith("/")
      ? cleanPath
      : `/${cleanPath}`
    : "/";
  const baseWithPath = isAbsolute ? cleanPath : `${cleanBase}${normalizedPath}`;
  const cleanQuery = (query ?? "").trim().replace(/^\?/, "");

  if (!cleanQuery) {
    return baseWithPath;
  }
  const separator = baseWithPath.includes("?") ? "&" : "?";
  return `${baseWithPath}${separator}${cleanQuery}`;
}

function sanitizeHeaderSegment(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function serializeRequestBody(rawBody: unknown): string {
  if (rawBody === undefined || rawBody === null) {
    return "";
  }
  if (typeof rawBody === "string") {
    return rawBody;
  }
  try {
    return JSON.stringify(rawBody);
  } catch {
    return String(rawBody);
  }
}

/**
 * Builds a clean, POSIX-safe `curl` command for a captured traffic entry.
 */
export function buildCurlCommand(
  entry: CurlEntryInput | TrafficEvent,
  engineBaseUrl: string
): string {
  const method = (entry.method || "GET").trim().toUpperCase();
  const fullUrl = resolveTargetUrl(engineBaseUrl, entry.path, entry.query);

  const rawBody =
    entry.request_body !== undefined
      ? entry.request_body
      : "body" in entry
      ? entry.body
      : undefined;
  const serializedBody =
    method !== "GET" && method !== "HEAD" ? serializeRequestBody(rawBody) : "";

  const seenLower = new Set<string>();
  const headerLines: string[] = [];

  const addHeader = (rawName: string, rawValue: string) => {
    const name = sanitizeHeaderSegment(rawName);
    const value = sanitizeHeaderSegment(rawValue);
    if (!name || !value) return;
    const lower = name.toLowerCase();
    if (SKIPPED_HEADERS.has(lower) || seenLower.has(lower)) return;
    seenLower.add(lower);
    headerLines.push(`  -H ${shellEscapeSingleQuoted(`${name}: ${value}`)}`);
  };

  const sourceHeaders =
    entry.request_headers && Object.keys(entry.request_headers).length > 0
      ? entry.request_headers
      : entry.headers;

  if (sourceHeaders) {
    for (const [key, value] of Object.entries(sourceHeaders)) {
      if (typeof value === "string") {
        addHeader(key, value);
      }
    }
  }

  if (entry.idempotency_key) {
    addHeader("Idempotency-Key", entry.idempotency_key);
  }

  if (
    serializedBody &&
    entry.content_type &&
    entry.content_type !== "—" &&
    !seenLower.has("content-type")
  ) {
    addHeader("Content-Type", entry.content_type);
  }

  const parts: string[] = [
    `curl -X ${method} ${shellEscapeSingleQuoted(fullUrl)}`,
    ...headerLines,
  ];

  if (serializedBody) {
    parts.push(`  --data-raw ${shellEscapeSingleQuoted(serializedBody)}`);
  }

  return parts.join(" \\\n");
}
