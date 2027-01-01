// Says, in words, what a save changed — "Notes: "old" → "new"" — for the audit
// log entries of Governance, the Summary and the hand-added Intelligence lines,
// so the log shows what was there before and what it became, not just that
// something was saved. Pure: the routes give it the stored values and the input.

function norm(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "yes" : "no";
  return String(value);
}

function show(value: string): string {
  return value === "" ? "(empty)" : `"${value}"`;
}

/** One line per labelled field whose value the save changes. A field left out
 * of `after` (undefined) is not being changed. */
export function describeChanges(
  labels: Record<string, string>,
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown>,
  format: Record<string, (value: unknown) => string> = {}
): string[] {
  const lines: string[] = [];
  for (const [key, label] of Object.entries(labels)) {
    if (after[key] === undefined) continue;
    const fmt = format[key] ?? norm;
    const was = fmt(before?.[key]);
    const now = fmt(after[key]);
    if (was !== now) lines.push(`${label}: ${show(was)} → ${show(now)}`);
  }
  return lines;
}

/** Imagery entries as a comparable text (who / when / kind / saved), ignoring
 * the stamps the server adds. */
export function imageryEntriesText(value: unknown): string {
  let list: unknown = value;
  if (typeof value === "string") {
    try {
      list = JSON.parse(value);
    } catch {
      return value;
    }
  }
  if (!Array.isArray(list)) return "";
  return list
    .map(
      (e: { cin?: string; rowTime?: string; type?: string; saved?: boolean }) =>
        `${e.cin ?? ""} ${e.rowTime ?? ""} ${e.type || "—"}${e.saved ? " saved" : ""}`
    )
    .join("; ");
}
