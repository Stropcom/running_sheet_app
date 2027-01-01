import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  getCertificationsByRowIds,
  getMembersByRowIds,
  getRowsBySheetId,
  getRunningSheetById,
  getRunningSheetsByOperation,
  getGovernanceRecord,
  upsertGovernanceRecord,
  type GovernanceUpsertInput,
  getGovernanceRecordsBySheetIds,
  computeGovernancePercent,
  computeAllRowsSigned,
  getSheetSummary,
  upsertSheetSummary,
  completeSheetSummary,
  reopenSheetSummary,
  createAuditLog,
} from "../db";
import { assertCanCompleteSummary } from "./_helpers";
import { stampImagerySaved } from "@shared/imageryStamp";
import { describeChanges, imageryEntriesText } from "@shared/auditChanges";

// A tick that was never set reads as "no".
const yesNo = (v: unknown) => (v ? "yes" : "no");

// What each governance field is called in the audit log.
const GOVERNANCE_LABELS: Record<string, string> = {
  dueDate: "Due date",
  summaryNotification: "Summary complete",
  sentToIO: "Sent to IO",
  linked: "Linked",
  savedInOpFolder: "Saved in operation folder",
  savedInInvestigatorTransferDrive: "Saved in investigator transfer drive",
  imageryTaken: "Imagery taken",
  coverPage: "Cover page",
  sheetCell: "Sheet cell",
  notes: "Notes",
  imageryEntries: "Imagery entries",
};

/** RS Governance Folder */
export const governanceRouter = router({
  /** Get (or auto-create) governance record for a sheet */
  getBySheet: protectedProcedure
    .input(z.object({ sheetId: z.number() }))
    .query(async ({ input }) => {
      const sheet = await getRunningSheetById(input.sheetId);
      if (!sheet) throw new TRPCError({ code: "NOT_FOUND" });
      let record = await getGovernanceRecord(input.sheetId);
      if (!record) {
        // Auto-create with due date = sheet createdAt + 7 days
        const dueDate =
          new Date(sheet.createdAt).getTime() + 7 * 24 * 60 * 60 * 1000;
        record = await upsertGovernanceRecord({
          sheetId: input.sheetId,
          dueDate,
        });
      }
      if (!record) return null;
      // Map legacy DB column isurv → summaryNotification for the client
      return { ...record, summaryNotification: record.isurv };
    }),

  /** Governance completion summary for all sheets in an operation */
  summaryByOperation: protectedProcedure
    .input(z.object({ operationId: z.number() }))
    .query(async ({ input }) => {
      const sheets = await getRunningSheetsByOperation(input.operationId);
      if (!sheets.length) return [];
      const sheetIds = sheets.map(s => s.id);
      const rowIds: number[] = [];
      const rowsBySheet: Record<number, { id: number }[]> = {};
      for (const s of sheets) {
        const rows = await getRowsBySheetId(s.id);
        rowsBySheet[s.id] = rows;
        rows.forEach(r => rowIds.push(r.id));
      }
      const [allMembers, allCerts, govRecords] = await Promise.all([
        getMembersByRowIds(rowIds),
        getCertificationsByRowIds(rowIds),
        getGovernanceRecordsBySheetIds(sheetIds),
      ]);
      return sheets.map(sheet => {
        const rows = rowsBySheet[sheet.id] ?? [];
        const allSigned =
          rows.length > 0 && computeAllRowsSigned(rows, allMembers, allCerts);
        const rec = govRecords.find(g => g.sheetId === sheet.id) ?? null;
        const percent = computeGovernancePercent(rec, allSigned);
        const isOverdue =
          rec?.dueDate != null && Date.now() > rec.dueDate && percent < 100;
        return {
          sheetId: sheet.id,
          sheetTitle: sheet.title,
          sheetCreatedAt: sheet.createdAt,
          overallPercent: percent,
          isComplete: percent === 100,
          isOverdue,
          dueDate: rec?.dueDate ?? null,
        };
      });
    }),

  /** Update governance record fields */
  update: protectedProcedure
    .input(
      z.object({
        sheetId: z.number(),
        dueDate: z.number().nullable().optional(),
        summaryNotification: z.boolean().optional(),
        sentToIO: z.boolean().optional(),
        linked: z.boolean().optional(),
        savedInOpFolder: z.boolean().optional(),
        savedInInvestigatorTransferDrive: z.boolean().optional(),
        imageryTaken: z.boolean().optional(),
        coverPage: z.boolean().optional(),
        // Which field was toggled (so server can attach CIN automatically)
        toggledField: z
          .enum([
            "summaryNotification",
            "sentToIO",
            "linked",
            "savedInOpFolder",
            "savedInInvestigatorTransferDrive",
            "imageryTaken",
            "coverPage",
          ])
          .optional(),
        // New value of the toggled field (true = ticked, false = unticked)
        toggledValue: z.boolean().optional(),
        sheetCell: z.string().nullable().optional(),
        imageryEntries: z
          .array(
            z.object({
              cin: z.string(),
              rowTime: z.string(),
              type: z.enum(["photo", "video", ""]),
              saved: z.boolean(),
              // Sent back as stored; the server decides who it was
              // (shared/imageryStamp.ts) and ignores these.
              savedByCIN: z.string().nullable().optional(),
              savedByName: z.string().nullable().optional(),
            })
          )
          .optional(),
        notes: z.string().nullable().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      // Ticking "Summary complete" completes the summary, so it takes the
      // same permission as the Summary tab's Complete button: the listed Team
      // Leader or an Admin. (Unticking is the same as reopening the summary,
      // which any member can do.)
      if (
        input.summaryNotification === true ||
        (input.toggledField === "summaryNotification" &&
          input.toggledValue === true)
      )
        await assertCanCompleteSummary(ctx.user, input.sheetId);
      const userCIN = ctx.user.cin ?? ctx.user.username ?? "Unknown";
      const userName = ctx.user.name ?? ctx.user.username ?? "Unknown";
      // Build CIN + Name update: set when ticking, clear when unticking
      const cinUpdate: Partial<GovernanceUpsertInput> = {};
      if (input.toggledField && input.toggledValue !== undefined) {
        const cinValue = input.toggledValue ? userCIN : null;
        const nameValue = input.toggledValue ? userName : null;
        const cinFieldMap: Record<string, keyof GovernanceUpsertInput> = {
          summaryNotification: "isurvCIN",
          sentToIO: "sentToIOCIN",
          linked: "linkedCIN",
          savedInOpFolder: "savedInOpFolderCIN",
          savedInInvestigatorTransferDrive:
            "savedInInvestigatorTransferDriveCIN",
          imageryTaken: "imageryTakenCIN",
          coverPage: "coverPageCIN",
        };
        const nameFieldMap: Record<string, keyof GovernanceUpsertInput> = {
          summaryNotification: "isurvName",
          sentToIO: "sentToIOName",
          linked: "linkedName",
          savedInOpFolder: "savedInOpFolderName",
          savedInInvestigatorTransferDrive:
            "savedInInvestigatorTransferDriveName",
          imageryTaken: "imageryTakenName",
          coverPage: "coverPageName",
        };
        const cinField = cinFieldMap[input.toggledField];
        const nameField = nameFieldMap[input.toggledField];
        if (cinField)
          (cinUpdate as Record<string, string | null>)[cinField] = cinValue;
        if (nameField)
          (cinUpdate as Record<string, string | null>)[nameField] = nameValue;
      }
      // Imagery rows marked Saved are stamped with the officer who pressed
      // it (CIN and name), as the Team Leader items are.
      let imageryEntries = input.imageryEntries;
      if (imageryEntries) {
        let stored: { cin: string; rowTime: string; saved: boolean }[] = [];
        try {
          stored = JSON.parse(
            (await getGovernanceRecord(input.sheetId))?.imageryEntries ?? "[]"
          );
        } catch {
          stored = [];
        }
        imageryEntries = stampImagerySaved(stored, imageryEntries, {
          cin: userCIN,
          name: userName,
        });
      }
      const before = await getGovernanceRecord(input.sheetId);
      const record = await upsertGovernanceRecord({
        ...input,
        ...(imageryEntries ? { imageryEntries } : {}),
        ...cinUpdate,
      } as Parameters<typeof upsertGovernanceRecord>[0]);
      // Governance sign-offs are part of the record: what was ticked or
      // changed, what it was before, who did it and when.
      const changes = describeChanges(
        GOVERNANCE_LABELS,
        before as Record<string, unknown> | null,
        { ...input, ...(imageryEntries ? { imageryEntries } : {}) },
        {
          summaryNotification: yesNo,
          sentToIO: yesNo,
          linked: yesNo,
          savedInOpFolder: yesNo,
          savedInInvestigatorTransferDrive: yesNo,
          imageryTaken: yesNo,
          coverPage: yesNo,
          dueDate: v =>
            v == null || v === ""
              ? ""
              : new Date(Number(v)).toISOString().slice(0, 10),
          imageryEntries: imageryEntriesText,
        }
      );
      if (changes.length > 0)
        await createAuditLog({
          sheetId: input.sheetId,
          userId: ctx.user.id,
          userName: ctx.user.cin ?? "Unknown",
          userCIN: ctx.user.cin ?? undefined,
          action: "sheet_updated",
          details: `Governance — ${changes.join("; ")}`,
          createdAt: Date.now(),
        });

      // Keep the RS Summary tab's own complete/reopen state in sync with
      // this checkbox, and vice versa (see summary.complete/summary.reopen
      // below) — the two are meant to always agree.
      if (input.toggledField === "summaryNotification") {
        const existingSummary = await getSheetSummary(input.sheetId);
        if (input.toggledValue) {
          if (!existingSummary)
            await upsertSheetSummary({ sheetId: input.sheetId });
          if (!existingSummary?.completedAt)
            await completeSheetSummary(input.sheetId, userCIN);
        } else if (existingSummary?.completedAt) {
          await reopenSheetSummary(input.sheetId, userCIN);
        }
      }
      return record;
    }),
});
