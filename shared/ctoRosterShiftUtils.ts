// CTO Roster — shift code metadata, ported from roster_app's shared/shiftUtils.ts.
// Colours live in client/src/index.css as --shift-* CSS variables / .shift-*
// utility classes (same palette, ported verbatim).

export const SHIFT_CODES = [
  "d",
  "a",
  "r",
  "o",
  "l",
  "c",
  "tt",
  "dep",
  "doc",
  "adoc",
  "ad",
  "aoc",
] as const;
export type ShiftCode = (typeof SHIFT_CODES)[number];

/** Full human-readable label for each shift code */
export const SHIFT_LABELS: Record<ShiftCode, string> = {
  d: "Day",
  a: "Arvo",
  r: "Rest Day",
  o: "Rest on-call",
  l: "Leave",
  c: "Court",
  tt: "Training",
  dep: "Deployment",
  doc: "Day on-call",
  adoc: "Admin",
  ad: "Admin",
  aoc: "Arvo on-call",
};

/**
 * Default start time for each shift code. Day and Arvo (and their on-call
 * versions) are 9 hours: Day 06:00-15:00, Arvo 13:00-22:00. These match the
 * start times the EA compliance engine assumes (shared/ctoRosterShiftDuration.ts)
 * and the CTO Weekly Tasking's Day 0600-1500 / Arvo 1300-2200.
 */
export const SHIFT_TIMES: Record<ShiftCode, string> = {
  d: "06:00",
  a: "13:00",
  r: "",
  o: "",
  l: "",
  c: "",
  tt: "",
  dep: "",
  doc: "06:00",
  adoc: "10:00",
  ad: "10:00",
  aoc: "13:00",
};

/** CSS utility class for each shift code (see index.css) */
export function shiftClass(code: string): string {
  const map: Record<string, string> = {
    d: "shift-d",
    a: "shift-a",
    r: "shift-r",
    o: "shift-o",
    l: "shift-l",
    c: "shift-c",
    tt: "shift-tt",
    dep: "shift-dep",
    doc: "shift-doc",
    adoc: "shift-adoc",
    ad: "shift-ad",
    aoc: "shift-aoc",
  };
  return map[code.toLowerCase()] ?? "bg-muted text-muted-foreground";
}

/** Shift codes that count as "on duty" for the summary row */
export const ON_DUTY_CODES = new Set(["d", "a", "ad", "adoc", "aoc", "doc"]);

/** Shift codes that count as "on call" for the on-call total row */
export const ON_CALL_CODES = new Set(["o", "doc", "adoc", "aoc"]);

/**
 * The shifts My Shifts' figures count: from today to 31 December of the
 * CURRENT calendar year — not on to the end of the roster, which now runs into
 * the next year (a shift already worked shouldn't keep inflating today's
 * count, and next year's shifts belong to next year's figures). On 1 January
 * the figures start again for the new year. `todayISO` is YYYY-MM-DD.
 */
export function shiftsRemainingThisYear<T extends { shiftDate: string }>(
  shifts: readonly T[],
  todayISO: string
): T[] {
  return shiftsForYearFromToday(shifts, Number(todayISO.slice(0, 4)), todayISO);
}

/**
 * The shifts of one calendar year, counted from the current date: from today
 * for this year, from 1 January for a later year (all of it is ahead of today),
 * to 31 December. A year that is already over has nothing.
 */
export function shiftsForYearFromToday<T extends { shiftDate: string }>(
  shifts: readonly T[],
  year: number,
  todayISO: string
): T[] {
  const yearStart = `${year}-01-01`;
  const from = todayISO > yearStart ? todayISO : yearStart;
  const yearEnd = `${year}-12-31`;
  return shifts.filter(s => s.shiftDate >= from && s.shiftDate <= yearEnd);
}

/** The years My Shifts has figures for: this calendar year and every later
 * year the roster runs into (2026 and 2027 while it ends on 31 Dec 2027). */
export function figureYears(todayISO: string, rosterEndISO: string): number[] {
  const first = Number(todayISO.slice(0, 4));
  const last = Number(rosterEndISO.slice(0, 4));
  const out: number[] = [];
  for (let y = first; y <= last; y++) out.push(y);
  return out.length ? out : [first];
}

export const ROSTER_START = "2026-05-18";
export const ROSTER_END = "2027-12-31";

export const TEAM_NAMES = ["Team 1", "Team 2", "PTT", "Capability"] as const;
