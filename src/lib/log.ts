/**
 * Minimal structured logger. JSON lines in production (for log aggregation),
 * readable in development. Dependency-free.
 *
 * Privacy (GDPR/APPI): callers log EVENTS + safe fields (ids, counts, statuses)
 * — never CV document contents or personal data. As a backstop the logger
 * redacts field keys that look sensitive and serializes Errors to {name,message}
 * only (never full objects/stack frames that might carry query strings or PII).
 */

type LogLevel = "info" | "warn" | "error";
type LogFields = Record<string, unknown>;

const SENSITIVE_KEY = /token|secret|password|authorization|cookie|database_url|email|orcid/i;
/**
 * The per-source durations and counts of a build (`orcid.works`, `orcid.education`):
 * the key names the SOURCE, the value is a small number. The bound keeps an
 * identifier out: the lowest ORCID iD read as a number is above 100 million.
 */
const ORCID_SOURCE_KEY = /^orcid\.[a-z]+$/i;
const MAX_SOURCE_FIGURE = 10_000_000;
const MAX_LINE = 4000;
const MAX_DEPTH = 6;

function isSensitive(key: string, value: unknown): boolean {
  if (!SENSITIVE_KEY.test(key)) return false;
  const isSourceFigure =
    ORCID_SOURCE_KEY.test(key) && typeof value === "number" && Math.abs(value) < MAX_SOURCE_FIGURE;
  return !isSourceFigure;
}

/**
 * Reduce a value for logging. Errors → {name,message} (no stack/PII); objects +
 * arrays are walked RECURSIVELY so a sensitive key nested under a benign one
 * (e.g. `{ request: { headers: { authorization } } }`) is still redacted. A
 * depth cap bounds pathological/circular structures.
 */
function serialize(value: unknown, depth = 0): unknown {
  if (value instanceof Error) return { name: value.name, message: value.message };
  if (value === null || typeof value !== "object") return value;
  if (depth >= MAX_DEPTH) return "[depth-limit]";
  if (Array.isArray(value)) return value.map((v) => serialize(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = isSensitive(k, v) ? "[redacted]" : serialize(v, depth + 1);
  }
  return out;
}

function redact(fields: LogFields): LogFields {
  const out: LogFields = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = isSensitive(k, v) ? "[redacted]" : serialize(v);
  }
  return out;
}

function emit(level: LogLevel, event: string, fields?: LogFields): void {
  const safe = fields ? redact(fields) : undefined;
  const sink = level === "error" ? console.error : level === "warn" ? console.warn : console.log;

  if (process.env.NODE_ENV === "production") {
    let line: string;
    try {
      line = JSON.stringify({ level, event, ...(safe ?? {}) });
    } catch {
      line = JSON.stringify({ level, event, _fieldsError: "unserialisable" });
    }
    sink(line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}…` : line);
  } else {
    sink(`[${level}] ${event}`, safe ?? "");
  }
}

export const logger = {
  info: (event: string, fields?: LogFields) => emit("info", event, fields),
  warn: (event: string, fields?: LogFields) => emit("warn", event, fields),
  error: (event: string, fields?: LogFields) => emit("error", event, fields),
};
