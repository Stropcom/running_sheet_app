/**
 * The time on a new row.
 *
 * A row made with Add Row used to arrive with no time ("Set time"), so every
 * row needed a tap before it could be used. It now arrives stamped with the
 * current time on the operation's clock (its time zone — Perth for the older
 * operations) — still editable like any other. Only where that is a fair
 * reading of the officer's intention: a time the caller already gave is never
 * replaced, and a sheet dated some other day (backfilled, or for tomorrow) gets
 * no time at all rather than today's clock on the wrong day. Pure rules — the
 * server's row.create applies them (server/routers/row.ts), so every way of
 * adding a row gets the same.
 */

import {
  DEFAULT_OPERATION_TIME_ZONE,
  clockIn,
  operationTimeZoneOf,
} from "./operationTimeZone";

/** Minutes after midnight and the calendar date, for an instant, on the
 * operation's clock (`timeZone`; Perth when none is given — every operation
 * made before time zones existed). */
export function perthMinutesAndDate(
  now: Date,
  timeZone: string = DEFAULT_OPERATION_TIME_ZONE
): {
  minutes: number;
  dateISO: string;
} {
  const { minutes, dateISO } = clockIn(now, operationTimeZoneOf(timeZone));
  return { minutes, dateISO };
}

/** "03:40 PM" — the way a row's time is written everywhere on the sheet. */
export function formatRowTime(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${String(m % 60).padStart(2, "0")} ${
    h24 < 12 ? "AM" : "PM"
  }`;
}

export interface RowTime {
  time?: string;
  timeMinutes?: number;
  /** This rule wrote the time. */
  stamped: boolean;
}

export function rowTimeForNewRow(args: {
  now: Date;
  /** The sheet's date (YYYY-MM-DD), when it has one. */
  sheetDate?: string | null;
  time?: string;
  timeMinutes?: number;
  /** The operation's time zone — the clock the new row is stamped from. */
  timeZone?: string | null;
}): RowTime {
  const given =
    (args.time !== undefined && args.time.trim() !== "") ||
    args.timeMinutes !== undefined;
  if (given)
    return { time: args.time, timeMinutes: args.timeMinutes, stamped: false };
  const { minutes, dateISO } = perthMinutesAndDate(
    args.now,
    operationTimeZoneOf(args.timeZone)
  );
  // A sheet for another day: no time, the officer sets it.
  if (args.sheetDate && args.sheetDate !== dateISO)
    return { time: args.time, timeMinutes: args.timeMinutes, stamped: false };
  return { time: formatRowTime(minutes), timeMinutes: minutes, stamped: true };
}
