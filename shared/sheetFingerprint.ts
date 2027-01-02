// The sheet fingerprint — a SHA-256 checksum of a running sheet's certified
// content, printed in the footer of the running sheet PDF once EVERY row on the
// sheet is certified, and recorded in the Sheet history each time the sheet
// becomes fully certified (a "revision"). A printed copy can then be matched
// to the history: same number = the certified version, a different number = the
// sheet was changed and certified again since, and the history shows what.
//
// Pure rules (no database, no clock); the hashing is SHA-256 on the server.
import type { RowSnapshot } from "./rowHistory";

export const SHEET_FINGERPRINT_KIND = "sheet_fingerprint";

/** The content a fingerprint covers for one row: what is printed on it and who
 * signed when, and each photo's own fingerprint. Not row numbers or the locked
 * flag — they carry no evidence. */
function rowContent(r: RowSnapshot) {
  return [
    r.rowId,
    r.time,
    r.timeMinutes,
    r.rowDate,
    r.observation,
    r.members,
    [...r.signatures]
      .sort((a, b) => a.cin.localeCompare(b.cin) || a.at - b.at)
      .map(s => [s.cin, s.by, s.at]),
    [...r.photos].sort((a, b) => a.id - b.id).map(p => [p.id, p.sha256]),
  ];
}

/** The text that is hashed for a sheet: every row's content, in row order. */
export function fingerprintInput(rows: RowSnapshot[]): string {
  return JSON.stringify(
    [...rows].sort((a, b) => a.rowId - b.rowId).map(rowContent)
  );
}

/** A sheet is fully certified when it has rows and every one is locked (a row
 * locks when every CIN on it has signed). */
export function isFullyCertified(rows: { isLocked: boolean }[]): boolean {
  return rows.length > 0 && rows.every(r => r.isLocked);
}

/** What is stored with each recorded revision. */
export interface FingerprintRecord {
  fingerprint: string;
  revision: number;
  rows: number;
}

/** The hex split into lines for printing: 64 characters as two lines of 32,
 * each in groups of 8. */
export function fingerprintLines(hex: string): string[] {
  const groups = hex.match(/.{1,8}/g) ?? [];
  const lines: string[] = [];
  for (let i = 0; i < groups.length; i += 4)
    lines.push(groups.slice(i, i + 4).join(" "));
  return lines;
}

/** Tidies what someone typed from a printout: letters and digits only, lower
 * case (spaces, colons and dashes between groups are ignored). */
export function normaliseTypedFingerprint(text: string): string {
  return text.toLowerCase().replace(/[^0-9a-f]/g, "");
}

export interface RevisionLike {
  revision: number;
  fingerprint: string;
}

/** Which recorded revision a typed fingerprint belongs to: the full number, or
 * at least its first 12 characters. Null when it matches none (or is too
 * short to say). */
export function matchTypedFingerprint<T extends RevisionLike>(
  typed: string,
  revisions: T[]
): T | null {
  const t = normaliseTypedFingerprint(typed);
  if (t.length < 12) return null;
  return revisions.find(r => r.fingerprint.startsWith(t)) ?? null;
}
