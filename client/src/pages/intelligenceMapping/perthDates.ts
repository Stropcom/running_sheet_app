// ── Date helpers (shared with SheetDetail logic) — on the operation's clock ──
import { todayOnOperationClock } from "@/lib/opTimeZone";

export const _PERTH_OFFSET_SUFFIX = "T00:00:00+08:00";

export const _PERTH_OFFSET_MS = 8 * 60 * 60 * 1000;

export const _PERTH_TIME_ZONE = "Australia/Perth";

export function _ymdToPerthMs(ymd: string) {
  return new Date(`${ymd}${_PERTH_OFFSET_SUFFIX}`).getTime();
}

export function _addDaysToYmd(ymd: string, days: number) {
  const perthMs = _ymdToPerthMs(ymd) + days * 86400000;
  const d = new Date(perthMs + _PERTH_OFFSET_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

export function _formatPerthDateLabel(ymd: string) {
  return new Date(`${ymd}T12:00:00Z`)
    .toLocaleDateString("en-AU", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    })
    .toUpperCase();
}

/** Today's date on the operation's clock (name kept from when it was Perth's). */
export function _getTodayPerthYmd() {
  return todayOnOperationClock();
}
