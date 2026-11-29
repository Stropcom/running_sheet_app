// One clock per operation.
//
// Every time on a running sheet is written in the LOCAL time of the place the
// operation is run — Tasmania's clock for a Hobart operation, Perth's for a
// Perth one — whoever types it and wherever they are, and whether the person
// tapped Now, a card button, or the server stamped the row. Before this, the
// server and the card buttons stamped Perth time while "Now" and the Map's
// Quick Entry used the device's own clock, so one sheet could hold Tasmanian
// and Perth times side by side. Each operation now has ONE time zone, and
// every place that writes "now" or "today" reads it from here.
//
// The seven zones cover the eight States and Territories (ACT shares
// Sydney's). Perth never changes its clock; the others move for daylight
// saving, which is why a zone name is kept — never a fixed offset.

import type { AuState } from "./geocodeQuery";

export const DEFAULT_OPERATION_TIME_ZONE = "Australia/Perth";

export const OPERATION_TIME_ZONES: readonly {
  id: string;
  label: string;
  states: string;
}[] = [
  { id: "Australia/Perth", label: "Perth (Western Australia)", states: "WA" },
  {
    id: "Australia/Darwin",
    label: "Darwin (Northern Territory)",
    states: "NT",
  },
  {
    id: "Australia/Adelaide",
    label: "Adelaide (South Australia)",
    states: "SA",
  },
  { id: "Australia/Brisbane", label: "Brisbane (Queensland)", states: "QLD" },
  {
    id: "Australia/Sydney",
    label: "Sydney / Canberra (NSW, ACT)",
    states: "NSW, ACT",
  },
  { id: "Australia/Melbourne", label: "Melbourne (Victoria)", states: "VIC" },
  { id: "Australia/Hobart", label: "Hobart (Tasmania)", states: "TAS" },
];

const IDS = new Set(OPERATION_TIME_ZONES.map(z => z.id));

export function isOperationTimeZone(v: unknown): v is string {
  return typeof v === "string" && IDS.has(v);
}

/** A stored zone, or Perth when it is missing or not one of ours. */
export function operationTimeZoneOf(v: string | null | undefined): string {
  return isOperationTimeZone(v) ? v : DEFAULT_OPERATION_TIME_ZONE;
}

const STATE_ZONE: Record<AuState, string> = {
  WA: "Australia/Perth",
  NT: "Australia/Darwin",
  SA: "Australia/Adelaide",
  QLD: "Australia/Brisbane",
  NSW: "Australia/Sydney",
  ACT: "Australia/Sydney",
  VIC: "Australia/Melbourne",
  TAS: "Australia/Hobart",
};

export function timeZoneForState(state: AuState): string {
  return STATE_ZONE[state];
}

// Other names for the same clocks a device may report.
const ALIASES: Record<string, string> = {
  "Australia/West": "Australia/Perth",
  "Australia/North": "Australia/Darwin",
  "Australia/South": "Australia/Adelaide",
  "Australia/Broken_Hill": "Australia/Adelaide",
  "Australia/Yancowinna": "Australia/Adelaide",
  "Australia/Queensland": "Australia/Brisbane",
  "Australia/Lindeman": "Australia/Brisbane",
  "Australia/NSW": "Australia/Sydney",
  "Australia/ACT": "Australia/Sydney",
  "Australia/Canberra": "Australia/Sydney",
  "Australia/Lord_Howe": "Australia/Sydney",
  "Australia/LHI": "Australia/Sydney",
  "Australia/Victoria": "Australia/Melbourne",
  "Australia/Tasmania": "Australia/Hobart",
  "Australia/Currie": "Australia/Hobart",
  "Antarctica/Macquarie": "Australia/Hobart",
};

/** One of our zones for a device's own zone name, or null when the device is
 * not on an Australian clock (the caller then keeps Perth). */
export function operationZoneForDevice(
  deviceZone: string | null | undefined
): string | null {
  if (!deviceZone) return null;
  if (isOperationTimeZone(deviceZone)) return deviceZone;
  return ALIASES[deviceZone] ?? null;
}

/** The wall clock in `timeZone` at `now`: minutes after midnight, the hour and
 * minute, and the calendar date (YYYY-MM-DD). */
export function clockIn(
  now: Date,
  timeZone: string
): { minutes: number; hour: number; minute: number; dateISO: string } {
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone: operationTimeZoneOf(timeZone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? "0";
  const hour = Number(get("hour")) % 24;
  const minute = Number(get("minute"));
  return {
    minutes: hour * 60 + minute,
    hour,
    minute,
    dateISO: `${get("year")}-${get("month")}-${get("day")}`,
  };
}

/** The calendar date in `timeZone` at `now` — "today" for that operation. */
export function todayIn(now: Date, timeZone: string): string {
  return clockIn(now, timeZone).dateISO;
}

/** "03:40 PM" for a time of day given in minutes. */
export function timeText(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${String(m % 60).padStart(2, "0")} ${
    h24 < 12 ? "AM" : "PM"
  }`;
}
