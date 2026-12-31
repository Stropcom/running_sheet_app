// Continuing each team's base shift pattern into the future.
//
// The roster has no automatic pattern: a team's shifts are whatever was entered.
// Filling a new year by hand is slow, so this works the pattern out from what a
// team's people actually worked in the last weeks before a start date, and says
// what it would write from that date on. Pure and deterministic — no guessing:
//
//  - A team's pattern repeats every `cycleDays` days: 14 for Team 1 and Team 2
//    (they swap Days and Arvos every week), 7 for every other team. The day
//    `fromDate` is day 0 of the new cycle, so the pattern simply carries on from
//    the day before it — whichever weekday that is.
//  - Each day of the cycle takes the code (and start time) most of the team's
//    people had on that day of the cycle over the look-back weeks. Leave, Court,
//    Training and Deployment are not part of a base pattern and are not counted;
//    an on-call code counts as the shift it sits on (Day on-call is a Day, Rest
//    on-call a Rest Day), because on-call is rostered on top of the pattern.
//  - Only the BASE shifts are filled: nothing is ever written over a day that
//    already has a shift (so leave and anything entered for the new year stays).
//
// A day of the cycle that nobody in the sample had a base shift on is left empty
// rather than invented, and the preview says how many samples agreed, so the
// admin can see how sure each day is before anything is written.

/** The shifts the pattern is built from: a Day, an Arvo, Admin, or a Rest Day. */
const BASE_OF: Record<string, string> = {
  d: "d",
  a: "a",
  ad: "ad",
  r: "r",
  // on-call overlays count as the shift they are on
  doc: "d",
  aoc: "a",
  adoc: "ad",
  o: "r",
};

/** Whether a code is one a base pattern is made of (and what base it is). */
export function baseCodeOf(shiftCode: string): string | null {
  return BASE_OF[shiftCode] ?? null;
}

/** Length of a team's cycle in days: two weeks for Team 1 and Team 2 (they
 * alternate Days and Arvos), one week for every other team. */
export function cycleDaysForTeam(teamName: string): number {
  const n = teamName.trim().toLowerCase().replace(/\s+/g, " ");
  return n === "team 1" || n === "team 2" ? 14 : 7;
}

export interface PatternShift {
  shiftDate: string;
  shiftCode: string;
  shiftTime: string | null;
}

export interface CycleSlot {
  /** Day of the cycle: 0 is `fromDate`. */
  offset: number;
  shiftCode: string;
  shiftTime: string | null;
  /** How many samples had exactly this shift on this day of the cycle… */
  agree: number;
  /** …out of how many base-shift samples there were. */
  of: number;
}

const DAY_MS = 86_400_000;
const dayNumber = (iso: string): number => {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
};

export function addDaysISO(iso: string, n: number): string {
  return new Date((dayNumber(iso) + n) * DAY_MS).toISOString().slice(0, 10);
}

/** Day of the cycle (0 … cycleDays − 1) that `date` falls on, counting from
 * `fromDate`; dates before it wrap round, so the look-back lines up. */
export function cycleOffset(
  fromDate: string,
  date: string,
  cycleDays: number
): number {
  const diff = dayNumber(date) - dayNumber(fromDate);
  return ((diff % cycleDays) + cycleDays) % cycleDays;
}

/**
 * A team's cycle, worked out from its people's shifts in the `lookbackDays`
 * before `fromDate`. `shifts` is every shift of the team's members (any dates);
 * only the look-back window is read. Slots that no base shift was seen on are
 * `null`. Ties go to the shift worked most recently.
 */
export function deriveTeamCycle(args: {
  fromDate: string;
  cycleDays: number;
  lookbackDays: number;
  shifts: readonly PatternShift[];
}): (CycleSlot | null)[] {
  const { fromDate, cycleDays, lookbackDays } = args;
  const windowStart = addDaysISO(fromDate, -lookbackDays);
  type Tally = { code: string; time: string | null; n: number; last: string };
  const tallies: Map<string, Tally>[] = Array.from(
    { length: cycleDays },
    () => new Map()
  );
  const totals = new Array<number>(cycleDays).fill(0);
  for (const s of args.shifts) {
    if (s.shiftDate < windowStart || s.shiftDate >= fromDate) continue;
    const base = baseCodeOf(s.shiftCode);
    if (!base) continue;
    // an on-call overlay has the shift's own time only when it was written
    const time = s.shiftTime || null;
    const off = cycleOffset(fromDate, s.shiftDate, cycleDays);
    const key = `${base}|${time ?? ""}`;
    const t = tallies[off].get(key) ?? {
      code: base,
      time,
      n: 0,
      last: "",
    };
    t.n++;
    if (s.shiftDate > t.last) t.last = s.shiftDate;
    tallies[off].set(key, t);
    totals[off]++;
  }
  return tallies.map((m, offset) => {
    let best: Tally | null = null;
    for (const t of Array.from(m.values()))
      if (!best || t.n > best.n || (t.n === best.n && t.last > best.last))
        best = t;
    return best
      ? {
          offset,
          shiftCode: best.code,
          shiftTime: best.time,
          agree: best.n,
          of: totals[offset],
        }
      : null;
  });
}

export interface PatternFill {
  shiftDate: string;
  shiftCode: string;
  shiftTime: string | null;
}

/**
 * The shifts to write for one person from `fromDate` to `untilDate` (both
 * included): their team's cycle repeated, leaving out any day the person
 * already has a shift on (`existingDates`) and any day the cycle is empty on.
 */
export function fillsForMember(args: {
  fromDate: string;
  untilDate: string;
  cycle: readonly (CycleSlot | null)[];
  existingDates: ReadonlySet<string>;
}): PatternFill[] {
  const { fromDate, untilDate, cycle } = args;
  const out: PatternFill[] = [];
  const days = dayNumber(untilDate) - dayNumber(fromDate);
  for (let i = 0; i <= days; i++) {
    const slot = cycle[i % cycle.length];
    if (!slot) continue;
    const shiftDate = addDaysISO(fromDate, i);
    if (args.existingDates.has(shiftDate)) continue;
    out.push({
      shiftDate,
      shiftCode: slot.shiftCode,
      shiftTime: slot.shiftTime,
    });
  }
  return out;
}
