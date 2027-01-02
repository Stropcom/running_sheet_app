// Row history — the court record of what happened to a running sheet row AFTER
// it was first fully certified. Pure rules only (no database, no clock), so the
// server records with them, the Sheet history page shows with them and
// server/rowHistory.test.ts pins them down.
//
// A row is "sealed" the first time every CIN on it has certified. From then on
// the server keeps, in the background and with nothing extra for an officer to
// do, a snapshot of the row at each step: the certified version, each edit
// (old and new), the signatures removed and given again, photos added or
// withdrawn, and the row's deletion.

export const ROW_HISTORY_KINDS = [
  "sealed",
  "recertified",
  "unlocked",
  "signature_removed",
  "amended",
  "photo_added",
  "photo_withdrawn",
  "deleted",
  // Not about one row: the sheet became fully certified (see
  // shared/sheetFingerprint.ts). rowId is 0 and afterJson a FingerprintRecord.
  "sheet_fingerprint",
] as const;
export type RowHistoryKind = (typeof ROW_HISTORY_KINDS)[number];

export const ROW_HISTORY_LABELS: Record<RowHistoryKind, string> = {
  sealed: "Certified (all CINs signed)",
  recertified: "Certified again",
  unlocked: "Unlocked for editing",
  signature_removed: "Signature removed",
  amended: "Changed after certification",
  photo_added: "Photo added",
  photo_withdrawn: "Photo withdrawn",
  deleted: "Row deleted",
  sheet_fingerprint: "Sheet fingerprint recorded",
};

export interface SnapshotPhoto {
  id: number;
  key: string;
  url: string;
  mimeType: string;
  /** SHA-256 of the stored file — the photo's fingerprint. */
  sha256: string | null;
  caption: string | null;
  uploadedByCIN: string | null;
  uploadedAt: number;
}

export interface SnapshotSignature {
  /** The CIN on the row that was signed for. */
  cin: string;
  /** The CIN of the officer who signed. */
  by: string;
  at: number;
}

export interface RowSnapshot {
  rowId: number;
  sheetId: number;
  rowNumber: number;
  time: string | null;
  timeMinutes: number | null;
  rowDate: string | null;
  observation: string;
  /** The CINs on the row, in order ("(space)" for a spacer). */
  members: string[];
  signatures: SnapshotSignature[];
  photos: SnapshotPhoto[];
  locked: boolean;
}

export interface RowChange {
  field: "time" | "date" | "observation" | "members" | "signatures" | "photos";
  label: string;
  before: string;
  after: string;
}

const SPACER = "__SPACE__";

/** The display name of a CIN entry (a spacer is not a person). */
export function memberLabel(name: string): string {
  return name === SPACER ? "(space)" : name;
}

function list(values: string[]): string {
  return values.length ? values.join(", ") : "—";
}

function signaturesText(sigs: SnapshotSignature[]): string {
  return list(
    [...sigs]
      .sort((a, b) => a.cin.localeCompare(b.cin))
      .map(s => (s.by === s.cin ? s.cin : `${s.cin} (by ${s.by})`))
  );
}

function photosText(photos: SnapshotPhoto[]): string {
  return list(
    [...photos]
      .sort((a, b) => a.id - b.id)
      .map(p => `Photo ${p.id}${p.sha256 ? ` [${p.sha256.slice(0, 12)}]` : ""}`)
  );
}

/** Every difference between two versions of a row a reader would care about.
 * Empty when nothing that is printed on the row changed. */
export function diffSnapshots(
  before: RowSnapshot | null,
  after: RowSnapshot | null
): RowChange[] {
  if (!before || !after) return [];
  const out: RowChange[] = [];
  const add = (
    field: RowChange["field"],
    label: string,
    b: string,
    a: string
  ) => {
    if (b !== a) out.push({ field, label, before: b, after: a });
  };
  add("time", "Time", before.time ?? "—", after.time ?? "—");
  add("date", "Date", before.rowDate ?? "—", after.rowDate ?? "—");
  add(
    "observation",
    "Observation",
    before.observation ?? "",
    after.observation ?? ""
  );
  add(
    "members",
    "CINs on the row",
    list(before.members.map(memberLabel)),
    list(after.members.map(memberLabel))
  );
  add(
    "signatures",
    "Signatures",
    signaturesText(before.signatures),
    signaturesText(after.signatures)
  );
  add("photos", "Photos", photosText(before.photos), photosText(after.photos));
  return out;
}

/** Do the two versions differ in anything other than the signatures? Used to
 * decide whether a save on a sealed row is a real change worth recording. */
export function contentChanged(
  before: RowSnapshot | null,
  after: RowSnapshot | null
): boolean {
  return diffSnapshots(before, after).some(
    c => c.field !== "signatures" && c.field !== "photos"
  );
}

// ─── Word-level difference (for showing old → new text) ─────────────────────

export interface DiffPiece {
  kind: "same" | "removed" | "added";
  text: string;
}

// A word with the space after it, so a run of changed words reads as one
// removed block and one added block rather than being broken up by the single
// spaces between them matching each other.
function tokens(text: string): string[] {
  return text.match(/\s+|\S+\s*/g) ?? [];
}

/** A word-by-word comparison of two texts: what stayed, what was taken out and
 * what was put in. Long texts fall back to "all removed, all added" rather than
 * spend a long time on the comparison. */
export function wordDiff(before: string, after: string): DiffPiece[] {
  const a = tokens(before);
  const b = tokens(after);
  if (before === after) return before ? [{ kind: "same", text: before }] : [];
  if (a.length * b.length > 4_000_000) {
    return [
      ...(before ? [{ kind: "removed" as const, text: before }] : []),
      ...(after ? [{ kind: "added" as const, text: after }] : []),
    ];
  }
  // Longest common subsequence table.
  const n = a.length;
  const m = b.length;
  const table: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0)
  );
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] =
        a[i] === b[j]
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const pieces: DiffPiece[] = [];
  const push = (kind: DiffPiece["kind"], text: string) => {
    const last = pieces[pieces.length - 1];
    if (last && last.kind === kind) last.text += text;
    else pieces.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      push("same", a[i]);
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      push("removed", a[i]);
      i++;
    } else {
      push("added", b[j]);
      j++;
    }
  }
  while (i < n) push("removed", a[i++]);
  while (j < m) push("added", b[j++]);
  return pieces;
}

// ─── Tamper-evident chain ────────────────────────────────────────────────────

/** The fields of an entry that its hash covers. Every one is a value exactly as
 * stored (the snapshots as the JSON text written), so checking later needs no
 * re-serialising. */
export interface ChainableEntry {
  sheetId: number;
  rowId: number;
  kind: string;
  actorUserId: number | null;
  actorCIN: string | null;
  createdAt: number;
  beforeJson: string | null;
  afterJson: string | null;
  note: string | null;
}

/** The text that is hashed for an entry: the previous entry's hash followed by
 * the entry's own fields. The hash function (SHA-256) lives on the server. */
export function chainInput(prevHash: string | null, e: ChainableEntry): string {
  return JSON.stringify([
    prevHash ?? "",
    e.sheetId,
    e.rowId,
    e.kind,
    e.actorUserId,
    e.actorCIN,
    e.createdAt,
    e.beforeJson,
    e.afterJson,
    e.note,
  ]);
}

export interface StoredEntry extends ChainableEntry {
  id: number;
  prevHash: string | null;
  hash: string;
}

export interface ChainCheck {
  ok: boolean;
  /** Entries checked. */
  count: number;
  /** The hash of the last entry — print it on the report; a copy printed
   * earlier that no longer matches shows entries were removed at the end. */
  head: string | null;
  /** The first entry that does not fit, when `ok` is false. */
  brokenAtId: number | null;
  reason: string | null;
}

/** Walks a sheet's entries in order and checks each one's hash, and that each
 * points at the one before. `hashOf` is SHA-256 hex of the text. */
export function verifyChain(
  entries: StoredEntry[],
  hashOf: (text: string) => string
): ChainCheck {
  const ordered = [...entries].sort((x, y) => x.id - y.id);
  let prev: string | null = null;
  for (const e of ordered) {
    if ((e.prevHash ?? null) !== prev) {
      return {
        ok: false,
        count: ordered.length,
        head: prev,
        brokenAtId: e.id,
        reason:
          "An entry before this one is missing or was changed (it does not follow on from the one before it).",
      };
    }
    if (hashOf(chainInput(prev, e)) !== e.hash) {
      return {
        ok: false,
        count: ordered.length,
        head: prev,
        brokenAtId: e.id,
        reason: "This entry's contents do not match its checksum.",
      };
    }
    prev = e.hash;
  }
  return {
    ok: true,
    count: ordered.length,
    head: prev,
    brokenAtId: null,
    reason: null,
  };
}
