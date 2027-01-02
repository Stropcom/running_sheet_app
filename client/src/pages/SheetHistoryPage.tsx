// Sheet history — the court record of what happened to each running sheet row
// after it was first fully certified (see shared/rowHistory.ts). Read-only;
// officers do nothing to make it. Its own document: printed or saved from here,
// never part of the running sheet PDF.
import { useMemo, useState } from "react";
import { useLocation, useRoute } from "wouter";
import { ArrowLeft, Download, FileText } from "lucide-react";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { buildExportPreviewCloseBar } from "@/lib/exportPreviewCloseBar";
import {
  matchTypedFingerprint,
  normaliseTypedFingerprint,
} from "@shared/sheetFingerprint";
import { formatMoment } from "@/lib/sheetHistoryReport";
import {
  SHEET_HISTORY_CSS,
  buildSheetHistoryHtml,
  buildSheetHistoryPage,
  type ReportData,
} from "@/lib/sheetHistoryReport";

export default function SheetHistoryPage() {
  const [, params] = useRoute("/sheet-history/:sheetId");
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const sheetId = Number(params?.sheetId);
  const valid = Number.isInteger(sheetId) && sheetId > 0;
  const { data, isLoading, error } = trpc.rowHistory.bySheet.useQuery(
    { sheetId },
    { enabled: valid }
  );
  const printedBy = user?.cin ?? null;
  // Check a number read off a printed running sheet against the record.
  const [typed, setTyped] = useState("");
  const typedClean = normaliseTypedFingerprint(typed);
  const fingerprints = (data as unknown as ReportData | undefined)
    ?.fingerprints;
  const typedMatch =
    fingerprints && typedClean.length >= 12
      ? matchTypedFingerprint(typed, fingerprints)
      : null;
  const typedIsCurrent =
    !!typedMatch &&
    (data as unknown as ReportData).currentFingerprint ===
      typedMatch.fingerprint;
  const html = useMemo(
    () =>
      data
        ? buildSheetHistoryHtml(data as unknown as ReportData, printedBy)
        : "",
    [data, printedBy]
  );

  const print = () => {
    if (!data) return;
    const win = window.open("", "_blank");
    if (!win) {
      alert("Pop-up blocked. Please allow pop-ups and try again.");
      return;
    }
    win.document.write(
      buildSheetHistoryPage(
        data as unknown as ReportData,
        printedBy,
        buildExportPreviewCloseBar()
      )
    );
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 600);
  };

  return (
    <DashboardLayout>
      <div className="p-4 sm:p-6 lg:p-8 max-w-5xl">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-2xl font-semibold text-foreground flex items-center gap-2">
              <FileText className="w-6 h-6" />
              Sheet history
            </h1>
            <p className="text-muted-foreground text-sm mt-1">
              What happened to each row after it was certified — kept
              automatically, for court
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 w-full sm:w-auto">
            <Button
              size="sm"
              variant="outline"
              className="gap-2"
              onClick={() => setLocation("/audit")}
            >
              <ArrowLeft className="w-4 h-4" />
              Audit log
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="gap-2"
              disabled={!data}
              onClick={print}
            >
              <Download className="w-4 h-4" />
              Print / PDF
            </Button>
          </div>
        </div>

        {!valid && (
          <p className="text-sm text-muted-foreground">
            Open a running sheet's history from the Audit Log.
          </p>
        )}
        {valid && isLoading && <Skeleton className="h-64 w-full" />}
        {valid && error && (
          <p className="text-sm text-destructive">{error.message}</p>
        )}
        {data && (
          <div className="rounded-lg border border-border bg-white p-4 mb-4">
            <label
              htmlFor="fingerprint-check"
              className="block text-xs font-semibold uppercase text-foreground/70 mb-1.5"
            >
              Check a printed running sheet
            </label>
            <Input
              id="fingerprint-check"
              value={typed}
              onChange={e => setTyped(e.target.value)}
              placeholder="Type or paste the sheet fingerprint from the footer (at least the first 12 characters)"
              className="font-mono text-sm"
              autoComplete="off"
              spellCheck={false}
            />
            {typedClean.length >= 12 && (
              <p
                className={`mt-2 text-sm ${typedMatch ? "text-green-800" : "text-red-800"}`}
              >
                {typedMatch
                  ? `Matches revision ${typedMatch.revision}, recorded ${formatMoment(typedMatch.createdAt, data.sheet.timeZone)}${typedIsCurrent ? " — the sheet as it stands now." : " — an earlier version; the sheet has been changed and certified again since."}`
                  : "Not found. No version of this sheet ever recorded this fingerprint — that copy is not a certified version of this sheet."}
              </p>
            )}
          </div>
        )}
        {data && (
          <div className="rounded-lg border border-border bg-white p-4 sm:p-6 text-slate-900 overflow-x-auto">
            <style>{SHEET_HISTORY_CSS}</style>
            <div dangerouslySetInnerHTML={{ __html: html }} />
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
