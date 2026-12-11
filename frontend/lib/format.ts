/** Format an ISO/db timestamp (e.g. "2026-08-21 19:46:15.354381+08:00"). */
export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  // PostgreSQL style "YYYY-MM-DD HH:MM:SS.ffffff+TZ" is valid for Date in
  // modern browsers; add a defensive conversion.
  const t = new Date(value.replace(" ", "T"));
  if (Number.isNaN(t.getTime())) return value;
  return t.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/** Format a millisecond latency into a human string. */
export function formatMs(ms: number | null | undefined): string {
  if (ms == null) return "—";
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

/** Format an avg latency (comes from Postgres as a Decimal string). */
export function formatAvgLatency(value: string | null | undefined): string {
  if (value == null) return "—";
  const n = Number(value);
  if (Number.isNaN(n)) return value;
  if (n < 1000) return `${n.toFixed(1)} ms`;
  return `${(n / 1000).toFixed(2)} s`;
}

/** Pretty-print a JSON value, falling back to a string. */
export function formatJson(value: unknown, maxLen = 800): string {
  if (value == null) return "null";
  let out: string;
  if (typeof value === "string") {
    try {
      out = JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      out = value;
    }
  } else {
    out = JSON.stringify(value, null, 2);
  }
  return out.length > maxLen ? `${out.slice(0, maxLen)}…` : out;
}

export function shortDate(value: string | null | undefined): string {
  if (!value) return "—";
  return value.slice(0, 10);
}
