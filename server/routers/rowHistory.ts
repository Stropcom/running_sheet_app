import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  checkHistoryChain,
  currentSheetFingerprint,
  getOperationById,
  getRowHistoryBySheet,
  getRowsBySheetId,
  getRunningSheetById,
} from "../db";
import type { RowSnapshot } from "@shared/rowHistory";
import {
  SHEET_FINGERPRINT_KIND,
  isFullyCertified,
  type FingerprintRecord,
} from "@shared/sheetFingerprint";

function parse(json: string | null): RowSnapshot | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as RowSnapshot;
  } catch {
    return null;
  }
}

// The court record of a sheet: what happened to each row after it was first
// fully certified. Anyone who can reach the sheet can read it (the access
// guard covers `sheetId`); nothing here changes anything.
export const rowHistoryRouter = router({
  bySheet: protectedProcedure
    .input(z.object({ sheetId: z.number() }))
    .query(async ({ input }) => {
      const sheet = await getRunningSheetById(input.sheetId);
      if (!sheet)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Running sheet not found.",
        });
      const [operation, stored, rows, current] = await Promise.all([
        getOperationById(sheet.operationId),
        getRowHistoryBySheet(input.sheetId),
        getRowsBySheetId(input.sheetId),
        currentSheetFingerprint(input.sheetId),
      ]);
      const chain = checkHistoryChain(stored);
      return {
        sheet: {
          id: sheet.id,
          title: sheet.title,
          operationId: sheet.operationId,
          operationName: operation?.name ?? "",
          sheetDate: sheet.sheetDate ?? null,
          // Times in the report are written on the operation's own clock.
          timeZone: operation?.timeZone ?? "Australia/Perth",
        },
        generatedAt: Date.now(),
        chain,
        // Every time the sheet became fully certified: its fingerprint, as
        // printed in the running sheet's footer. `current` is the fingerprint
        // of the sheet as it is right now (null unless every row is certified).
        fingerprints: stored
          .filter(e => e.kind === SHEET_FINGERPRINT_KIND)
          .flatMap(e => {
            try {
              const rec = JSON.parse(e.afterJson ?? "") as FingerprintRecord;
              return [
                {
                  id: e.id,
                  createdAt: e.createdAt,
                  actorCIN: e.actorCIN,
                  note: e.note,
                  ...rec,
                },
              ];
            } catch {
              return [];
            }
          }),
        currentFingerprint: current?.fingerprint ?? null,
        fullyCertified: isFullyCertified(rows),
        entries: stored
          .filter(e => e.kind !== SHEET_FINGERPRINT_KIND)
          .map(e => ({
            id: e.id,
            rowId: e.rowId,
            kind: e.kind,
            actorCIN: e.actorCIN,
            createdAt: e.createdAt,
            note: e.note,
            hash: e.hash,
            before: parse(e.beforeJson),
            after: parse(e.afterJson),
          })),
        // Rows on the sheet now that have been certified (so a locked row that
        // has had no later change still shows, as "certified, unchanged").
        certifiedRows: rows
          .filter(r => r.isLocked || r.sealedAt != null)
          .map(r => ({
            rowId: r.id,
            rowNumber: r.rowNumber,
            time: r.time ?? null,
            rowDate: r.rowDate ?? null,
            observation: r.observation ?? "",
            isLocked: r.isLocked,
            sealedAt: r.sealedAt ?? null,
          })),
        totalRows: rows.length,
      };
    }),
});
