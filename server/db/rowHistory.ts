// Row history — written in the background, never asked of an officer. See
// shared/rowHistory.ts for what is recorded and why.
//
// A row is sealed the first time it is fully certified (`sheet_rows.sealedAt`).
// From then on every change to it — an edit, people added or removed, a
// signature taken away or given again, a photo added or withdrawn, the row's
// deletion — appends an entry here with the row as it was and as it became,
// who did it and the server's time. Entries are chained per sheet (each holds
// the hash of the one before) so a quiet change to an old entry is detectable.
//
// Rows that were already locked before this existed are sealed lazily: the
// first time anyone unlocks one, its certified version is captured just before
// the unlock, so the baseline is exactly what was signed.
import { createHash } from "node:crypto";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import {
  certifications,
  rowAttachments,
  rowHistory,
  rowMembers,
  sheetRows,
} from "../../drizzle/schema";
import {
  chainInput,
  diffSnapshots,
  verifyChain,
  type ChainCheck,
  type RowHistoryKind,
  type RowSnapshot,
  type StoredEntry,
} from "../../shared/rowHistory";
import { storageGetBytes } from "../storage";
import { getDb } from "./core";

export interface HistoryActor {
  userId: number;
  cin: string;
}

export const BASELINE_NOTE =
  "Recorded when row history began: this row was already certified, so this is the certified version. Changes made to it before then were not recorded.";

export function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

// ─── Snapshots ───────────────────────────────────────────────────────────────

/** The fingerprint of a photo's stored file — taken at upload, or worked out
 * (and kept) the first time a sealed row needs it. Null when the file can't be
 * read. */
async function fingerprintOf(att: {
  id: number;
  key: string;
  sha256: string | null;
}): Promise<string | null> {
  if (att.sha256) return att.sha256;
  try {
    const hash = sha256Hex(await storageGetBytes(att.key));
    const db = await getDb();
    if (db)
      await db
        .update(rowAttachments)
        .set({ sha256: hash })
        .where(eq(rowAttachments.id, att.id));
    return hash;
  } catch {
    return null;
  }
}

/** The row as it stands now: text, time, people, signatures and live photos. */
export async function snapshotRow(rowId: number): Promise<RowSnapshot | null> {
  const db = await getDb();
  if (!db) return null;
  const [row] = await db
    .select()
    .from(sheetRows)
    .where(eq(sheetRows.id, rowId))
    .limit(1);
  if (!row) return null;
  const [members, certs, photos] = await Promise.all([
    db
      .select()
      .from(rowMembers)
      .where(eq(rowMembers.rowId, rowId))
      .orderBy(asc(rowMembers.sortOrder), asc(rowMembers.id)),
    db
      .select()
      .from(certifications)
      .where(
        and(eq(certifications.rowId, rowId), eq(certifications.isActive, true))
      ),
    db
      .select()
      .from(rowAttachments)
      .where(
        and(eq(rowAttachments.rowId, rowId), isNull(rowAttachments.deletedAt))
      )
      .orderBy(asc(rowAttachments.id)),
  ]);
  const nameOf = new Map(members.map(m => [m.id, m.memberName]));
  const snapshotPhotos = [];
  for (const p of photos) {
    snapshotPhotos.push({
      id: p.id,
      key: p.key,
      url: p.url,
      mimeType: p.mimeType,
      sha256: await fingerprintOf(p),
      caption: p.caption ?? null,
      uploadedByCIN: p.uploadedByCIN ?? null,
      uploadedAt: new Date(p.createdAt).getTime(),
    });
  }
  return {
    rowId: row.id,
    sheetId: row.sheetId,
    rowNumber: row.rowNumber,
    time: row.time ?? null,
    timeMinutes: row.timeMinutes ?? null,
    rowDate: row.rowDate ?? null,
    observation: row.observation ?? "",
    members: members.map(m => m.memberName),
    signatures: certs.map(c => ({
      cin: nameOf.get(c.memberId) ?? "?",
      by: c.certifiedByCIN,
      at: c.certifiedAt,
    })),
    photos: snapshotPhotos,
    locked: row.isLocked,
  };
}

// ─── Appending (chained per sheet) ───────────────────────────────────────────

// Two entries for the same sheet written at once must not both claim the same
// "previous" one, so appends for a sheet run one after another.
const chainQueues = new Map<number, Promise<unknown>>();
function inSheetQueue<T>(sheetId: number, fn: () => Promise<T>): Promise<T> {
  const previous = chainQueues.get(sheetId) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(fn);
  const settled = run.catch(() => undefined);
  chainQueues.set(sheetId, settled);
  settled.then(() => {
    if (chainQueues.get(sheetId) === settled) chainQueues.delete(sheetId);
  });
  return run;
}

export async function appendRowHistory(p: {
  sheetId: number;
  rowId: number;
  kind: RowHistoryKind;
  actor: HistoryActor | null;
  before: RowSnapshot | null;
  after: RowSnapshot | null;
  note?: string | null;
}): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await inSheetQueue(p.sheetId, async () => {
    const [last] = await db
      .select({ hash: rowHistory.hash })
      .from(rowHistory)
      .where(eq(rowHistory.sheetId, p.sheetId))
      .orderBy(desc(rowHistory.id))
      .limit(1);
    const entry = {
      sheetId: p.sheetId,
      rowId: p.rowId,
      kind: p.kind,
      actorUserId: p.actor?.userId ?? null,
      actorCIN: p.actor?.cin ?? null,
      createdAt: Date.now(),
      beforeJson: p.before ? JSON.stringify(p.before) : null,
      afterJson: p.after ? JSON.stringify(p.after) : null,
      note: p.note ?? null,
    };
    const prevHash = last?.hash ?? null;
    const hash = sha256Hex(chainInput(prevHash, entry));
    await db.insert(rowHistory).values({ ...entry, prevHash, hash });
  });
}

// ─── What the routes call ────────────────────────────────────────────────────

/** Call BEFORE changing a row. Returns the row as it is now when it has been
 * certified before (so the change is recorded), or null for a row that never
 * was (edits before certification are free and are not recorded). A row that
 * was locked before row history began is sealed here, so the baseline is the
 * exact certified version. */
export async function beginSealedChange(
  rowId: number
): Promise<RowSnapshot | null> {
  const db = await getDb();
  if (!db) return null;
  const [row] = await db
    .select()
    .from(sheetRows)
    .where(eq(sheetRows.id, rowId))
    .limit(1);
  if (!row) return null;
  if (row.sealedAt == null) {
    if (!row.isLocked) return null;
    const certs = await db
      .select({ at: certifications.certifiedAt })
      .from(certifications)
      .where(
        and(eq(certifications.rowId, rowId), eq(certifications.isActive, true))
      );
    const sealedAt = certs.length
      ? Math.max(...certs.map(c => c.at))
      : Date.now();
    const [claimed] = await db
      .update(sheetRows)
      .set({ sealedAt })
      .where(and(eq(sheetRows.id, rowId), isNull(sheetRows.sealedAt)));
    if ((claimed as { affectedRows?: number }).affectedRows) {
      await appendRowHistory({
        sheetId: row.sheetId,
        rowId,
        kind: "sealed",
        actor: null,
        before: null,
        after: await snapshotRow(rowId),
        note: BASELINE_NOTE,
      });
    }
  }
  return snapshotRow(rowId);
}

/** Call AFTER changing a sealed row (with what `beginSealedChange` returned). */
export async function recordSealedChange(
  rowId: number,
  actor: HistoryActor,
  kind: RowHistoryKind,
  before: RowSnapshot,
  note?: string
): Promise<void> {
  const after = await snapshotRow(rowId);
  if (!after) return;
  // A save that changes nothing printed on the row isn't a change.
  if (kind === "amended" && diffSnapshots(before, after).length === 0) return;
  await appendRowHistory({
    sheetId: after.sheetId,
    rowId,
    kind,
    actor,
    before,
    after,
    note,
  });
}

/** Call after a row becomes fully certified (every CIN has signed): the first
 * time seals it, later times are a re-certification. */
export async function recordRowCertified(
  rowId: number,
  actor: HistoryActor
): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const [row] = await db
    .select()
    .from(sheetRows)
    .where(eq(sheetRows.id, rowId))
    .limit(1);
  if (!row) return;
  const after = await snapshotRow(rowId);
  if (!after) return;
  if (row.sealedAt == null) {
    const [claimed] = await db
      .update(sheetRows)
      .set({ sealedAt: Date.now() })
      .where(and(eq(sheetRows.id, rowId), isNull(sheetRows.sealedAt)));
    if (!(claimed as { affectedRows?: number }).affectedRows) return;
    await appendRowHistory({
      sheetId: row.sheetId,
      rowId,
      kind: "sealed",
      actor,
      before: null,
      after,
    });
  } else {
    await appendRowHistory({
      sheetId: row.sheetId,
      rowId,
      kind: "recertified",
      actor,
      before: null,
      after,
    });
  }
}

/** Call after a sealed row is deleted, with the snapshot taken before. */
export async function recordRowDeleted(
  before: RowSnapshot,
  actor: HistoryActor
): Promise<void> {
  await appendRowHistory({
    sheetId: before.sheetId,
    rowId: before.rowId,
    kind: "deleted",
    actor,
    before,
    after: null,
  });
}

// ─── Reading and checking ────────────────────────────────────────────────────

export async function getRowHistoryBySheet(
  sheetId: number
): Promise<StoredEntry[]> {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(rowHistory)
    .where(eq(rowHistory.sheetId, sheetId))
    .orderBy(asc(rowHistory.id));
}

export function checkHistoryChain(entries: StoredEntry[]): ChainCheck {
  return verifyChain(entries, sha256Hex);
}

/** Recording runs after the officer's change has been made, so a failure here
 * must not turn a saved change into an error on their screen (and a retry would
 * find nothing left to record). It is logged loudly instead. */
export async function recordQuietly(
  what: string,
  fn: () => Promise<void>
): Promise<void> {
  try {
    await fn();
  } catch (err) {
    console.error(`[rowHistory] FAILED to record ${what}:`, err);
  }
}
