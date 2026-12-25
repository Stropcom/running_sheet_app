// Part of the Team Duty Roster page: "Fill ahead" (admin only) — continues each
// team's base shift pattern into a new stretch of the roster. It reads what the
// team worked in its last twelve weeks (shared/rosterPatternContinue.ts), shows
// the cycle it found and what it would write, and only on "Fill" writes the base
// shifts — on days the person has no shift, so leave and anything already
// entered stays. Nothing is written by looking.

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CalendarPlus } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ROSTER_END,
  ROSTER_START,
  SHIFT_LABELS,
  shiftClass,
} from "@shared/ctoRosterShiftUtils";
import { addDaysISO } from "@shared/rosterPatternContinue";
import { cn } from "@/lib/utils";

/** The new stretch to fill by default: the whole of next calendar year (or what
 * is left of the roster). */
function defaultRange(): { from: string; until: string } {
  const nextYear = new Date().getFullYear() + 1;
  const clamp = (d: string) =>
    d < ROSTER_START ? ROSTER_START : d > ROSTER_END ? ROSTER_END : d;
  return {
    from: clamp(`${nextYear}-01-01`),
    until: clamp(`${nextYear}-12-31`),
  };
}

const weekday = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-AU", {
    weekday: "short",
    timeZone: "UTC",
  });
const shortDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

export function FillAheadDialog() {
  const utils = trpc.useUtils();
  const [open, setOpen] = useState(false);
  const initial = useMemo(defaultRange, []);
  const [from, setFrom] = useState(initial.from);
  const [until, setUntil] = useState(initial.until);
  const [asked, setAsked] = useState<{ from: string; until: string } | null>(
    null
  );
  const [off, setOff] = useState<Set<number>>(new Set());

  const preview = trpc.ctoRoster.roster.previewContinuePattern.useQuery(
    { fromDate: asked?.from ?? from, untilDate: asked?.until ?? until },
    { enabled: open && asked !== null, retry: false }
  );
  const fill = trpc.ctoRoster.roster.continuePattern.useMutation({
    onSuccess: r => {
      toast.success(
        `Filled ahead: ${r.written} shift${r.written === 1 ? "" : "s"} written`,
        { description: `${r.fromDate} to ${r.untilDate}` }
      );
      void utils.ctoRoster.roster.getRange.invalidate();
      void utils.ctoRoster.eba.liveFindings.invalidate();
      setOpen(false);
    },
    onError: e => toast.error(e.message),
  });

  const teams = preview.data?.teams ?? [];
  const chosen = teams.filter(t => !off.has(t.teamId) && t.toWrite > 0);
  const total = chosen.reduce((n, t) => n + t.toWrite, 0);
  const valid = from >= ROSTER_START && until <= ROSTER_END && from <= until;

  return (
    <>
      <button
        onClick={() => {
          setAsked(null);
          setOff(new Set());
          setOpen(true);
        }}
        className="flex items-center justify-center gap-1 whitespace-nowrap px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors h-8 border-border text-muted-foreground hover:bg-muted"
      >
        <CalendarPlus className="h-3.5 w-3.5" />
        Fill ahead
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Fill ahead</DialogTitle>
            <DialogDescription>
              Continues each team's base shift pattern from what it worked in
              its last twelve weeks. Only Days, Arvos, Admin and Rest Days are
              filled — no leave or other shifts — and only on days with no shift
              yet, so anything already entered stays.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-semibold uppercase tracking-wide text-foreground/70">
              From
              <input
                type="date"
                value={from}
                min={ROSTER_START}
                max={ROSTER_END}
                onChange={e => {
                  setFrom(e.target.value);
                  setAsked(null);
                }}
                className="mt-1.5 h-9 w-full rounded-md border border-input bg-background px-3 text-sm font-normal normal-case tracking-normal text-foreground"
              />
            </label>
            <label className="text-xs font-semibold uppercase tracking-wide text-foreground/70">
              Until
              <input
                type="date"
                value={until}
                min={ROSTER_START}
                max={ROSTER_END}
                onChange={e => {
                  setUntil(e.target.value);
                  setAsked(null);
                }}
                className="mt-1.5 h-9 w-full rounded-md border border-input bg-background px-3 text-sm font-normal normal-case tracking-normal text-foreground"
              />
            </label>
          </div>
          <Button
            variant="outline"
            disabled={!valid || preview.isFetching}
            onClick={() => setAsked({ from, until })}
          >
            {preview.isFetching
              ? "Reading the roster…"
              : "Show what it would fill"}
          </Button>
          {preview.error && (
            <p className="text-sm text-destructive">{preview.error.message}</p>
          )}

          {asked &&
            !preview.isFetching &&
            teams.length === 0 &&
            !preview.error && (
              <p className="text-sm text-foreground/70">
                No teams with people.
              </p>
            )}
          <div className="flex flex-col gap-3">
            {teams.map(t => {
              const empty = t.cycle.every(s => s === null);
              return (
                <section
                  key={t.teamId}
                  className="rounded-lg border border-border bg-card p-3"
                >
                  <label className="flex items-center gap-2 text-sm font-semibold">
                    <Checkbox
                      checked={!off.has(t.teamId) && t.toWrite > 0}
                      disabled={t.toWrite === 0}
                      onCheckedChange={v =>
                        setOff(prev => {
                          const next = new Set(prev);
                          if (v) next.delete(t.teamId);
                          else next.add(t.teamId);
                          return next;
                        })
                      }
                    />
                    {t.teamName}
                    <span className="font-normal text-foreground/70">
                      · {t.memberCount}{" "}
                      {t.memberCount === 1 ? "person" : "people"} ·{" "}
                      {t.cycleDays}-day cycle
                    </span>
                  </label>
                  {empty ? (
                    <p className="mt-2 text-sm text-foreground/70">
                      No Day, Arvo, Admin or Rest shifts in the team's last
                      twelve weeks to continue — nothing to fill.
                    </p>
                  ) : (
                    <div className="mt-2 grid grid-cols-7 gap-1">
                      {t.cycle.map((slot, i) => {
                        const date = addDaysISO(asked!.from, i);
                        return (
                          <div
                            key={i}
                            className="flex flex-col items-center gap-0.5 text-center"
                          >
                            <span className="text-[11px] leading-tight text-foreground/70">
                              {weekday(date)}
                              <br />
                              {shortDate(date)}
                            </span>
                            {slot ? (
                              <span
                                className={cn(
                                  "w-full rounded px-0.5 py-1 text-xs font-semibold",
                                  shiftClass(slot.shiftCode)
                                )}
                                title={`${
                                  SHIFT_LABELS[
                                    slot.shiftCode as keyof typeof SHIFT_LABELS
                                  ] ?? slot.shiftCode
                                }${slot.shiftTime ? ` from ${slot.shiftTime}` : ""} — ${slot.agree} of ${slot.of} shifts agreed`}
                              >
                                {slot.shiftCode.toUpperCase()}
                                {slot.shiftTime && (
                                  <span className="block text-[11px] font-normal leading-tight">
                                    {slot.shiftTime}
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="w-full rounded border border-dashed px-0.5 py-1 text-xs text-foreground/60">
                                —
                              </span>
                            )}
                            {slot && slot.agree < slot.of && (
                              <span className="text-[11px] leading-none text-amber-700">
                                {slot.agree}/{slot.of}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <p className="mt-2 text-xs text-foreground/70">
                    Would write {t.toWrite} shift{t.toWrite === 1 ? "" : "s"}
                    {t.keptExisting > 0
                      ? `; ${t.keptExisting} day${t.keptExisting === 1 ? "" : "s"} with a shift already stay as they are`
                      : ""}
                    .
                  </p>
                </section>
              );
            })}
          </div>

          <DialogFooter className="gap-2 sm:justify-end">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={
                !asked ||
                preview.isFetching ||
                chosen.length === 0 ||
                fill.isPending
              }
              onClick={() =>
                fill.mutate({
                  fromDate: asked!.from,
                  untilDate: asked!.until,
                  teamIds: chosen.map(t => t.teamId),
                })
              }
            >
              {fill.isPending
                ? "Filling…"
                : `Fill ${total} shift${total === 1 ? "" : "s"}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
