// Sheet history — the court record of what happened to each running sheet row
// after it was first fully certified (see shared/rowHistory.ts). Read-only;
// officers do nothing to make it. Its own document: printed or saved from here,
// never part of the running sheet PDF.
import { useMemo } from "react";
import { useLocation, useRoute } from "wouter";
import { ArrowLeft, Download, FileText } from "lucide-react";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { buildExportPreviewCloseBar } from "@/lib/exportPreviewCloseBar";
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
          <div className="rounded-lg border border-border bg-white p-4 sm:p-6 text-slate-900 overflow-x-auto">
            <style>{SHEET_HISTORY_CSS}</style>
            <div dangerouslySetInnerHTML={{ __html: html }} />
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
