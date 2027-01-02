// The Sheet history report — the court record of what happened to each running
// sheet row after it was first fully certified. One pure function builds the
// whole document as HTML, so what the Sheet history page shows and what is
// printed / saved as a PDF are the same thing. Every piece of text that came
// from the database goes through `esc`.
//
// This is its own document: it is never part of the running sheet PDF.
import {
  ROW_HISTORY_LABELS,
  diffSnapshots,
  memberLabel,
  wordDiff,
  type RowHistoryKind,
  type RowSnapshot,
  type SnapshotPhoto,
} from "@shared/rowHistory";

export interface ReportEntry {
  id: number;
  rowId: number;
  kind: string;
  actorCIN: string | null;
  createdAt: number;
  note: string | null;
  hash: string;
  before: RowSnapshot | null;
  after: RowSnapshot | null;
}

export interface ReportData {
  sheet: {
    id: number;
    title: string;
    operationName: string;
    sheetDate: string | null;
    timeZone: string;
  };
  generatedAt: number;
  chain: {
    ok: boolean;
    count: number;
    head: string | null;
    brokenAtId: number | null;
    reason: string | null;
  };
  entries: ReportEntry[];
  /** Each time the sheet became fully certified (the number in the running
   * sheet's footer). */
  fingerprints?: {
    id: number;
    createdAt: number;
    actorCIN: string | null;
    note: string | null;
    fingerprint: string;
    revision: number;
    rows: number;
  }[];
  /** The fingerprint of the sheet as it is now (null unless fully certified). */
  currentFingerprint?: string | null;
  fullyCertified?: boolean;
  certifiedRows: {
    rowId: number;
    rowNumber: number;
    time: string | null;
    rowDate: string | null;
    observation: string;
    isLocked: boolean;
    sealedAt: number | null;
  }[];
  totalRows: number;
}

export function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** "30 Dec 2026, 13:51:04 AWST" — a moment on the operation's own clock. */
export function formatMoment(ms: number, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-AU", {
      timeZone,
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZoneName: "short",
    })
      .format(new Date(ms))
      .replace(" at ", ", ");
  } catch {
    return new Date(ms).toISOString();
  }
}

const KIND_TONE: Record<string, string> = {
  sealed: "ok",
  recertified: "ok",
  unlocked: "warn",
  signature_removed: "warn",
  amended: "change",
  photo_added: "change",
  photo_withdrawn: "bad",
  deleted: "bad",
};

export const SHEET_HISTORY_CSS = `
.sh{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#0f172a;font-size:13px;line-height:1.45}
.sh h1{font-size:20px;margin:0 0 2px}
.sh h2{font-size:15px;margin:0}
.sh .meta{color:#475569;font-size:12px;margin:0 0 12px}
.sh .integrity{border:1px solid;border-radius:6px;padding:8px 10px;margin:0 0 12px;font-size:12px}
.sh .integrity.good{border-color:#15803d;background:#f0fdf4;color:#14532d}
.sh .integrity.fail{border-color:#b91c1c;background:#fef2f2;color:#7f1d1d}
.sh .mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;word-break:break-all}
.sh .counts{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 14px}
.sh .count{border:1px solid #cbd5e1;border-radius:6px;padding:4px 9px;font-size:12px}
.sh .count b{font-size:14px}
.sh .how{color:#334155;font-size:12px;margin:0 0 16px}
.sh .row{border:1px solid #94a3b8;border-radius:6px;margin:0 0 14px;break-inside:auto}
.sh .row-head{background:#f1f5f9;border-bottom:1px solid #94a3b8;padding:8px 10px;border-radius:6px 6px 0 0}
.sh .row-head .sub{color:#475569;font-size:12px;margin-top:2px}
.sh .status{display:inline-block;border-radius:4px;padding:1px 6px;font-size:11px;font-weight:600;margin-left:6px}
.sh .status.deleted{background:#fee2e2;color:#991b1b}
.sh .status.live{background:#dcfce7;color:#166534}
.sh .entry{padding:9px 10px;border-top:1px solid #e2e8f0;break-inside:avoid}
.sh .entry:first-of-type{border-top:none}
.sh .entry-head{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;margin-bottom:4px}
.sh .tag{border-radius:4px;padding:1px 7px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.03em}
.sh .tag.ok{background:#dcfce7;color:#166534}
.sh .tag.warn{background:#fef3c7;color:#92400e}
.sh .tag.change{background:#dbeafe;color:#1e40af}
.sh .tag.bad{background:#fee2e2;color:#991b1b}
.sh .when{color:#334155;font-size:12px}
.sh .who{font-weight:600}
.sh .note{color:#475569;font-style:italic;font-size:12px;margin:2px 0}
.sh dl{display:grid;grid-template-columns:120px 1fr;gap:3px 10px;margin:4px 0}
.sh dt{color:#475569;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;padding-top:1px}
.sh dd{margin:0;word-break:break-word}
.sh .obs{white-space:pre-wrap}
.sh del{background:#fee2e2;color:#991b1b;text-decoration:line-through}
.sh ins{background:#dcfce7;color:#166534;text-decoration:underline}
.sh del+ins{margin-left:.4em}
.sh .arrow{color:#64748b}
.sh .photos{display:flex;flex-wrap:wrap;gap:10px;margin-top:4px}
.sh .photo{border:1px solid #cbd5e1;border-radius:6px;padding:6px;max-width:230px}
.sh .photo img{display:block;max-width:214px;max-height:150px;margin-bottom:4px;border-radius:3px}
.sh .photo .cap{font-size:11px;color:#334155}
.sh .empty{color:#64748b;padding:9px 10px}
.sh .fp{border:1px solid #94a3b8;border-radius:6px;margin:0 0 14px}
.sh .fp h2{background:#f1f5f9;border-bottom:1px solid #94a3b8;padding:8px 10px;border-radius:6px 6px 0 0}
.sh .fp p{margin:0;padding:8px 10px;font-size:12px;color:#334155}
.sh .fp .item{padding:8px 10px;border-top:1px solid #e2e8f0;break-inside:avoid}
.sh .fp .item.now{background:#f0fdf4}
.sh .fp .rev{display:inline-block;min-width:74px;font-weight:700}
.sh .fp .state{font-weight:600}
@media (max-width:600px){.sh dl{grid-template-columns:1fr}.sh dt{margin-top:4px}}
@media print{.sh .row{break-inside:auto}}
`;

function signaturesHtml(snap: RowSnapshot, tz: string): string {
  if (!snap.signatures.length) return "<i>None</i>";
  return [...snap.signatures]
    .sort((a, b) => a.at - b.at)
    .map(
      s =>
        `${esc(s.cin)}${s.by !== s.cin ? ` (signed by ${esc(s.by)})` : ""}, ${esc(formatMoment(s.at, tz))}`
    )
    .join("<br>");
}

function photoHtml(p: SnapshotPhoto, tz: string): string {
  return `<div class="photo">
    <img src="${esc(p.url)}" alt="Photo ${esc(p.id)}" loading="lazy">
    <div class="cap">Photo ${esc(p.id)} · ${esc(p.mimeType)}<br>
    Added ${esc(formatMoment(p.uploadedAt, tz))}${p.uploadedByCIN ? ` by ${esc(p.uploadedByCIN)}` : ""}${p.caption ? `<br>${esc(p.caption)}` : ""}<br>
    Fingerprint (SHA-256):<br><span class="mono">${p.sha256 ? esc(p.sha256) : "not available — the file could not be read"}</span></div>
  </div>`;
}

/** The row as it stood: the certified version, or the version at deletion. */
function fullVersionHtml(snap: RowSnapshot, tz: string): string {
  return `<dl>
    <dt>Time</dt><dd>${esc(snap.time ?? "—")}${snap.rowDate ? ` · ${esc(snap.rowDate)}` : ""}</dd>
    <dt>Observation</dt><dd class="obs">${esc(snap.observation)}</dd>
    <dt>CINs on the row</dt><dd>${esc(snap.members.map(memberLabel).join(", ") || "—")}</dd>
    <dt>Signatures</dt><dd>${signaturesHtml(snap, tz)}</dd>
    <dt>Photos</dt><dd>${
      snap.photos.length
        ? `<div class="photos">${snap.photos.map(p => photoHtml(p, tz)).join("")}</div>`
        : "<i>None</i>"
    }</dd>
  </dl>`;
}

function changesHtml(e: ReportEntry): string {
  const changes = diffSnapshots(e.before, e.after).filter(
    c => c.field !== "photos"
  );
  if (!changes.length) return "";
  const out = changes.map(c => {
    if (c.field === "observation") {
      const body = wordDiff(c.before, c.after)
        .map(p =>
          p.kind === "same"
            ? esc(p.text)
            : p.kind === "removed"
              ? `<del>${esc(p.text)}</del>`
              : `<ins>${esc(p.text)}</ins>`
        )
        .join("");
      return `<dt>${esc(c.label)}</dt><dd class="obs">${body}</dd>`;
    }
    return `<dt>${esc(c.label)}</dt><dd><del>${esc(c.before)}</del> <span class="arrow">→</span> <ins>${esc(c.after)}</ins></dd>`;
  });
  return `<dl>${out.join("")}</dl>`;
}

function photosOf(e: ReportEntry): {
  added: SnapshotPhoto[];
  removed: SnapshotPhoto[];
} {
  const before = new Map((e.before?.photos ?? []).map(p => [p.id, p]));
  const after = new Map((e.after?.photos ?? []).map(p => [p.id, p]));
  return {
    added: Array.from(after.values()).filter(p => !before.has(p.id)),
    removed: Array.from(before.values()).filter(p => !after.has(p.id)),
  };
}

function entryHtml(e: ReportEntry, tz: string): string {
  const kind = e.kind as RowHistoryKind;
  const label = ROW_HISTORY_LABELS[kind] ?? e.kind;
  const tone = KIND_TONE[e.kind] ?? "change";
  const who = e.actorCIN
    ? `by <span class="who">${esc(e.actorCIN)}</span>`
    : `<span class="who">recorded by the system</span>`;
  let body = "";
  if (e.kind === "sealed") {
    body = e.after ? fullVersionHtml(e.after, tz) : "";
  } else if (e.kind === "deleted") {
    body = e.before
      ? `<div class="note">The row as it was when it was deleted:</div>${fullVersionHtml(e.before, tz)}`
      : "";
  } else if (e.kind === "amended") {
    body = changesHtml(e);
  } else if (e.kind === "photo_added" || e.kind === "photo_withdrawn") {
    const { added, removed } = photosOf(e);
    const shown = e.kind === "photo_added" ? added : removed;
    body = shown.length
      ? `<div class="photos">${shown.map(p => photoHtml(p, tz)).join("")}</div>`
      : "";
  } else if (e.after) {
    // unlocked / signature removed / recertified: who has signed now.
    body = `<dl><dt>Signatures now</dt><dd>${signaturesHtml(e.after, tz)}</dd></dl>`;
  }
  return `<div class="entry">
    <div class="entry-head"><span class="tag ${tone}">${esc(label)}</span>
      <span class="when">${esc(formatMoment(e.createdAt, tz))}</span> <span>${who}</span></div>
    ${e.note ? `<div class="note">${esc(e.note)}</div>` : ""}
    ${body}
  </div>`;
}

/** Counts for the top of the report. */
export function historySummary(data: ReportData) {
  const rowsWith = (kind: string) =>
    new Set(data.entries.filter(e => e.kind === kind).map(e => e.rowId)).size;
  const certifiedEver = new Set([
    ...data.entries.map(e => e.rowId),
    ...data.certifiedRows.map(r => r.rowId),
  ]).size;
  return {
    certifiedEver,
    amended: rowsWith("amended"),
    deleted: rowsWith("deleted"),
    photosAdded: data.entries.filter(e => e.kind === "photo_added").length,
    photosWithdrawn: data.entries.filter(e => e.kind === "photo_withdrawn")
      .length,
    unchanged: data.certifiedRows.filter(
      r => !data.entries.some(e => e.rowId === r.rowId && e.kind !== "sealed")
    ).length,
  };
}

/** The sheet fingerprints: one line per time the sheet became fully
 * certified, the newest marked when it is the sheet as it stands. */
function fingerprintsHtml(data: ReportData, tz: string): string {
  const list = data.fingerprints ?? [];
  const current = data.currentFingerprint ?? null;
  const latest = list[list.length - 1];
  let state: string;
  if (!data.fullyCertified) {
    state =
      "Not every row on the sheet is certified right now, so the sheet has no current fingerprint. One is recorded each time the last row is certified.";
  } else if (latest && current === latest.fingerprint) {
    state = `The sheet as it stands now is <span class="state">revision ${latest.revision}</span> — its fingerprint matches the latest one recorded.`;
  } else {
    state =
      "The sheet is fully certified but this version has not been recorded yet. It is recorded the next time the running sheet is printed.";
  }
  const items = list
    .map((f, i) => {
      const isNow = i === list.length - 1 && current === f.fingerprint;
      return `<div class="item${isNow ? " now" : ""}"><span class="rev">Revision ${esc(f.revision)}</span>
        <span class="when">${esc(formatMoment(f.createdAt, tz))}</span>${f.actorCIN ? ` · by <span class="who">${esc(f.actorCIN)}</span>` : ""} · ${esc(f.rows)} ${f.rows === 1 ? "row" : "rows"}${isNow ? " · <b>current</b>" : ""}
        <br><span class="mono">${esc(f.fingerprint)}</span>${f.note ? `<div class="note">${esc(f.note)}</div>` : ""}</div>`;
    })
    .join("");
  return `<section class="fp"><h2>Sheet fingerprint</h2>
    <p>The running sheet prints this number in its footer once every row is certified. The same number on a printed copy and below means the copy is the sheet as it was certified; a number that is not listed here means that copy is not a certified version of this sheet. If the sheet is changed and certified again, a new revision is recorded.</p>
    <p>${state}</p>${items}</section>`;
}

/** The whole report, as HTML, styled by SHEET_HISTORY_CSS. */
export function buildSheetHistoryHtml(
  data: ReportData,
  printedBy: string | null
): string {
  const tz = data.sheet.timeZone;
  const sum = historySummary(data);
  const byRow = new Map<number, ReportEntry[]>();
  for (const e of data.entries) {
    const list = byRow.get(e.rowId) ?? [];
    list.push(e);
    byRow.set(e.rowId, list);
  }
  const liveRow = new Map(data.certifiedRows.map(r => [r.rowId, r]));
  // Rows that were certified but never touched since (nothing recorded).
  const untouched = data.certifiedRows.filter(r => !byRow.has(r.rowId));

  const sections = Array.from(byRow.entries())
    .map(([rowId, entries]: [number, ReportEntry[]]) => {
      const last = entries[entries.length - 1];
      const snap = last.after ?? last.before ?? entries[0].after;
      const deleted = last.kind === "deleted";
      const live = liveRow.get(rowId);
      const preview = (snap?.observation ?? "").slice(0, 110);
      return {
        order: snap?.rowNumber ?? 0,
        html: `<section class="row">
          <div class="row-head"><h2>Row at ${esc(snap?.time ?? "—")}${snap?.rowDate ? ` · ${esc(snap.rowDate)}` : ""}
            <span class="status ${deleted ? "deleted" : "live"}">${deleted ? "Deleted" : live?.isLocked ? "Certified" : "On the sheet"}</span></h2>
            <div class="sub">${esc(preview)}${(snap?.observation ?? "").length > 110 ? "…" : ""}</div></div>
          ${entries.map(e => entryHtml(e, tz)).join("")}
        </section>`,
      };
    })
    .sort((a, b) => a.order - b.order)
    .map(s => s.html)
    .join("");

  const untouchedHtml = untouched.length
    ? `<section class="row"><div class="row-head"><h2>Certified rows with no later change recorded (${untouched.length})</h2>
        <div class="sub">These rows were certified and nothing has been recorded against them since.</div></div>
        ${untouched
          .map(
            r =>
              `<div class="entry"><span class="when">${esc(r.time ?? "—")}${r.rowDate ? ` · ${esc(r.rowDate)}` : ""}</span> — ${esc(r.observation.slice(0, 160))}${r.observation.length > 160 ? "…" : ""}</div>`
          )
          .join("")}</section>`
    : "";

  const integrity = data.chain.ok
    ? `<div class="integrity good"><b>History intact.</b> ${data.chain.count} recorded ${data.chain.count === 1 ? "entry" : "entries"}, each linked to the one before; none has been altered or removed since it was written.
        ${data.chain.head ? `<br>Checksum of the last entry: <span class="mono">${esc(data.chain.head)}</span>` : ""}</div>`
    : `<div class="integrity fail"><b>History check FAILED.</b> ${esc(data.chain.reason ?? "")} (entry ${esc(data.chain.brokenAtId ?? "?")}). The record from that point cannot be relied on as unaltered.</div>`;

  const count = (n: number, one: string, many: string) =>
    `<div class="count"><b>${n}</b> ${esc(n === 1 ? one : many)}</div>`;

  return `<div class="sh">
    <h1>Sheet history — ${esc(data.sheet.title)}</h1>
    <p class="meta">${esc(data.sheet.operationName)}${data.sheet.sheetDate ? ` · sheet date ${esc(data.sheet.sheetDate)}` : ""}<br>
      Printed ${esc(formatMoment(data.generatedAt, tz))}${printedBy ? ` by ${esc(printedBy)}` : ""}. All times are on the operation's clock (${esc(tz)}).</p>
    ${integrity}
    <div class="counts">
      ${count(sum.certifiedEver, "row certified", "rows certified")}
      ${count(sum.amended, "row changed after certification", "rows changed after certification")}
      ${count(sum.deleted, "row deleted after certification", "rows deleted after certification")}
      ${count(sum.photosAdded, "photo added after certification", "photos added after certification")}
      ${count(sum.photosWithdrawn, "photo withdrawn after certification", "photos withdrawn after certification")}
    </div>
    <p class="how">This record is written automatically. Changes made to a row before it was first fully certified are not listed — they are part of writing the observation. From the first full certification on, every change is kept here with the row as it was, the row as it became, who did it and when. A row deleted after certification, and a photo withdrawn after certification, are kept in full.</p>
    ${fingerprintsHtml(data, tz)}
    ${sections}${untouchedHtml}
    ${!sections && !untouchedHtml ? `<p class="empty">No row on this sheet has been certified yet, so there is nothing to record.</p>` : ""}
  </div>`;
}

/** A standalone page for printing / saving as a PDF. */
export function buildSheetHistoryPage(
  data: ReportData,
  printedBy: string | null,
  closeBarHtml: string
): string {
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<title>Sheet history — ${esc(data.sheet.title)}</title>
<style>body{margin:0;padding:24px;background:#fff}${SHEET_HISTORY_CSS}@media print{body{padding:0}}</style>
</head><body>${buildSheetHistoryHtml(data, printedBy)}${closeBarHtml}</body></html>`;
}
