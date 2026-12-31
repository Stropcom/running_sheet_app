import { describe, expect, it } from "vitest";
import {
  addDaysISO,
  baseCodeOf,
  cycleDaysForTeam,
  cycleOffset,
  deriveTeamCycle,
  fillsForMember,
  type PatternShift,
} from "../shared/rosterPatternContinue";

// Team 1 and Team 2 swap Days and Arvos every week. Build a person's real-looking
// December 2026 from the pattern (Team 1 was on Days the week of 21 Dec).
const MON = "2026-10-05"; // a Monday, ten weeks of history before 2027
function team1Week(weekStart: string, days: boolean): PatternShift[] {
  const day = (n: number, code: string, time: string | null = null) => ({
    shiftDate: addDaysISO(weekStart, n),
    shiftCode: code,
    shiftTime: time,
  });
  return days
    ? [
        day(0, "d"),
        day(1, "d"),
        day(2, "d"),
        day(3, "d"),
        day(4, "d"),
        day(5, "r"),
        day(6, "r"),
      ]
    : [
        day(0, "r"),
        day(1, "a"),
        day(2, "a"),
        day(3, "a"),
        day(4, "a", "10:00"), // Friday arvo starts at 10:00
        day(5, "r"),
        day(6, "r"),
      ];
}
// weeks from 5 Oct: Arvos, Days, Arvos, Days … until 28 Dec (Arvos)
function team1History(until = "2027-01-01"): PatternShift[] {
  const out: PatternShift[] = [];
  for (let w = 0; addDaysISO(MON, w * 7) < until; w++)
    out.push(...team1Week(addDaysISO(MON, w * 7), w % 2 === 1));
  return out;
}

describe("a team's cycle length", () => {
  it("is two weeks for Team 1 and Team 2 and one week for every other team", () => {
    expect(cycleDaysForTeam("Team 1")).toBe(14);
    expect(cycleDaysForTeam(" team 2 ")).toBe(14);
    for (const n of ["PTT", "Capability", "OIC", "Admin"])
      expect(cycleDaysForTeam(n)).toBe(7);
  });
});

describe("base shifts only", () => {
  it("leave, court, training and deployment are not part of a pattern; on-call counts as its shift", () => {
    for (const c of ["l", "c", "tt", "dep", "", "zz"])
      expect(baseCodeOf(c)).toBeNull();
    expect(baseCodeOf("d")).toBe("d");
    expect(baseCodeOf("doc")).toBe("d");
    expect(baseCodeOf("aoc")).toBe("a");
    expect(baseCodeOf("adoc")).toBe("ad");
    expect(baseCodeOf("o")).toBe("r");
  });
});

describe("continuing Team 1's pattern from Friday 1 January 2027", () => {
  const from = "2027-01-01";
  const history = team1History();
  const cycle = deriveTeamCycle({
    fromDate: from,
    cycleDays: 14,
    lookbackDays: 84,
    shifts: history,
  });

  it("starts from the day the finishing pattern says: week of 28 Dec was Arvos, so Friday 1 Jan is the Friday arvo", () => {
    expect(cycle[0]).toMatchObject({ shiftCode: "a", shiftTime: "10:00" });
    // Sat 2 and Sun 3 Jan: rest; then the Days week from Mon 4 Jan
    expect(cycle[1]?.shiftCode).toBe("r");
    expect(cycle[2]?.shiftCode).toBe("r");
    expect([3, 4, 5, 6, 7].map(i => cycle[i]?.shiftCode)).toEqual([
      "d",
      "d",
      "d",
      "d",
      "d",
    ]);
    // the week after: Arvos (Mon rest, Tue–Thu arvo, Fri 10:00 arvo)
    expect([10, 11, 12, 13].map(i => cycle[i]?.shiftCode)).toEqual([
      "r",
      "a",
      "a",
      "a",
    ]);
  });

  it("is a clean 6-for-6 agreement on a regular history", () => {
    expect(cycle.every(s => s && s.agree === s.of && s.of >= 5)).toBe(true);
  });

  it("writes the pattern to the end of the year, a person's own existing days kept", () => {
    const fills = fillsForMember({
      fromDate: from,
      untilDate: "2027-01-14",
      cycle,
      existingDates: new Set(["2027-01-05"]), // leave already entered
    });
    expect(fills).toHaveLength(13); // 14 days, one already has a shift
    expect(fills.find(f => f.shiftDate === "2027-01-05")).toBeUndefined();
    expect(fills[0]).toEqual({
      shiftDate: "2027-01-01",
      shiftCode: "a",
      shiftTime: "10:00",
    });
    expect(fills.find(f => f.shiftDate === "2027-01-04")?.shiftCode).toBe("d");
    expect(fills.find(f => f.shiftDate === "2027-01-12")?.shiftCode).toBe("a");
  });

  it("carries on across the whole year: 31 Dec 2027 is a Friday in the Days or Arvos week the cycle says", () => {
    const fills = fillsForMember({
      fromDate: from,
      untilDate: "2027-12-31",
      cycle,
      existingDates: new Set(),
    });
    expect(fills).toHaveLength(365);
    // 31 Dec 2027 is 364 days after 1 Jan 2027 = 26 whole cycles: day 0 again
    expect(fills[fills.length - 1]).toMatchObject({
      shiftDate: "2027-12-31",
      shiftCode: "a",
      shiftTime: "10:00",
    });
  });

  it("leave in the last weeks does not change the pattern", () => {
    const withLeave = [
      ...history,
      // a week of leave on the Monday–Friday of 14 Dec, entered as leave
      ...[0, 1, 2, 3, 4].map(n => ({
        shiftDate: addDaysISO("2026-12-14", n),
        shiftCode: "l",
        shiftTime: null,
      })),
    ].filter(
      (s, i, all) =>
        // the leave replaces the shifts on those days
        !(
          s.shiftCode !== "l" &&
          all.some(l => l.shiftCode === "l" && l.shiftDate === s.shiftDate)
        )
    );
    const c = deriveTeamCycle({
      fromDate: from,
      cycleDays: 14,
      lookbackDays: 84,
      shifts: withLeave,
    });
    expect(c.map(s => s?.shiftCode)).toEqual(cycle.map(s => s?.shiftCode));
  });
});

describe("a one-week team (PTT, Capability, OIC, Admin)", () => {
  it("continues 0600–1400 Monday to Friday with Saturday and Sunday off", () => {
    const shifts: PatternShift[] = [];
    for (let w = 0; w < 12; w++)
      for (let n = 0; n < 7; n++)
        shifts.push({
          shiftDate: addDaysISO("2026-10-05", w * 7 + n),
          shiftCode: n < 5 ? "d" : "r",
          shiftTime: n < 5 ? "06:00" : null,
        });
    const cycle = deriveTeamCycle({
      fromDate: "2027-01-01", // a Friday
      cycleDays: 7,
      lookbackDays: 84,
      shifts,
    });
    const fills = fillsForMember({
      fromDate: "2027-01-01",
      untilDate: "2027-01-10",
      cycle,
      existingDates: new Set(),
    });
    // Fri 1 Jan works, Sat/Sun rest, Mon 4 – Fri 8 work, Sat/Sun rest
    expect(fills.map(f => f.shiftCode).join("")).toBe("drrdddddrr");
    expect(fills[0].shiftTime).toBe("06:00");
    expect(fills[1].shiftTime).toBeNull();
  });
});

describe("a day nobody worked a base shift on", () => {
  it("is left empty, never invented", () => {
    const cycle = deriveTeamCycle({
      fromDate: "2027-01-01",
      cycleDays: 7,
      lookbackDays: 28,
      shifts: [], // no history
    });
    expect(cycle.every(s => s === null)).toBe(true);
    expect(
      fillsForMember({
        fromDate: "2027-01-01",
        untilDate: "2027-01-31",
        cycle,
        existingDates: new Set(),
      })
    ).toEqual([]);
  });

  it("the offsets wrap correctly for dates before the start", () => {
    expect(cycleOffset("2027-01-01", "2026-12-31", 7)).toBe(6);
    expect(cycleOffset("2027-01-01", "2026-12-18", 14)).toBe(0);
    expect(cycleOffset("2027-01-01", "2027-01-15", 14)).toBe(0);
  });
});
