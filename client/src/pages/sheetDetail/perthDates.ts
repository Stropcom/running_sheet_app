// Calendar-day helpers for the running sheet. Everything on a sheet is written
// on its OPERATION's clock (client/src/lib/opTimeZone.ts), not Perth's and not
// the device's. The day arithmetic below is pure calendar maths (a fixed offset
// is used only to move between a date and a number, and is undone straight
// away), so it is the same in every zone; "today" and the date label are not.
import { todayOnOperationClock } from "@/lib/opTimeZone";

export const PERTH_OFFSET_SUFFIX = "T00:00:00+08:00";

export function ymdToPerthMs(ymd: string) {
  return new Date(`${ymd}${PERTH_OFFSET_SUFFIX}`).getTime();
}

export const PERTH_OFFSET_MS = 8 * 60 * 60 * 1000; // UTC+8 in milliseconds

export function addDaysToYmd(ymd: string, days: number) {
  // ymdToPerthMs gives Perth midnight as UTC ms (e.g. 2026-07-19 00:00 AWST = 2026-07-18 16:00 UTC).
  // After adding N days we must shift by +8h before reading UTC date components so that
  // the UTC year/month/day equals the Perth calendar date (otherwise +1 day stays on the same UTC date).
  const perthMs = ymdToPerthMs(ymd) + days * 86400000;
  const d = new Date(perthMs + PERTH_OFFSET_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** "MON, 30 NOV 2026" for a calendar date — the label of the date itself, the
 * same in every zone. */
export function formatPerthDateLabel(ymd: string) {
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
export function getTodayPerthYmd() {
  return todayOnOperationClock();
}
