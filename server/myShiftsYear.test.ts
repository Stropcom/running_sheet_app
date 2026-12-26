import { describe, expect, it } from "vitest";
import {
  figureYears,
  shiftsForYearFromToday,
  shiftsRemainingThisYear,
} from "../shared/ctoRosterShiftUtils";

const on = (...dates: string[]) =>
  dates.map(shiftDate => ({ shiftDate, shiftCode: "d" }));

describe("My Shifts figures are for the current calendar year", () => {
  const shifts = on(
    "2026-12-22",
    "2026-12-23",
    "2026-12-31",
    "2027-01-01",
    "2027-06-15"
  );

  it("counts from today to 31 December of this year, not on into the roster's next year", () => {
    expect(
      shiftsRemainingThisYear(shifts, "2026-12-23").map(s => s.shiftDate)
    ).toEqual(["2026-12-23", "2026-12-31"]);
  });

  it("starts again for the new year on 1 January", () => {
    expect(
      shiftsRemainingThisYear(shifts, "2027-01-01").map(s => s.shiftDate)
    ).toEqual(["2027-01-01", "2027-06-15"]);
  });

  it("today's shift counts; yesterday's does not; the last day of the year does", () => {
    const s = shiftsRemainingThisYear(shifts, "2026-12-31");
    expect(s.map(x => x.shiftDate)).toEqual(["2026-12-31"]);
  });

  it("an empty roster has nothing", () => {
    expect(shiftsRemainingThisYear([], "2026-12-23")).toEqual([]);
  });
});

describe("My Shifts has figures for each year the roster runs into, from the current date", () => {
  const shifts = on(
    "2026-12-22",
    "2026-12-23",
    "2026-12-31",
    "2027-01-01",
    "2027-06-15",
    "2027-12-31",
    "2028-01-01"
  );

  it("offers this year and every later year to the end of the roster", () => {
    expect(figureYears("2026-12-23", "2027-12-31")).toEqual([2026, 2027]);
    expect(figureYears("2027-03-01", "2027-12-31")).toEqual([2027]);
    expect(figureYears("2026-12-23", "2028-12-31")).toEqual([2026, 2027, 2028]);
    // past the roster's end: this year only, never an empty list
    expect(figureYears("2028-02-01", "2027-12-31")).toEqual([2028]);
  });

  it("2027's figures, seen from 23 Dec 2026, are the whole of 2027", () => {
    expect(
      shiftsForYearFromToday(shifts, 2027, "2026-12-23").map(s => s.shiftDate)
    ).toEqual(["2027-01-01", "2027-06-15", "2027-12-31"]);
  });

  it("this year's figures run from today to 31 December, as before", () => {
    expect(
      shiftsForYearFromToday(shifts, 2026, "2026-12-23").map(s => s.shiftDate)
    ).toEqual(["2026-12-23", "2026-12-31"]);
    expect(
      shiftsRemainingThisYear(shifts, "2026-12-23").map(s => s.shiftDate)
    ).toEqual(["2026-12-23", "2026-12-31"]);
  });

  it("later in 2027, 2027's figures are counted from the current date too", () => {
    expect(
      shiftsForYearFromToday(shifts, 2027, "2027-06-15").map(s => s.shiftDate)
    ).toEqual(["2027-06-15", "2027-12-31"]);
  });

  it("a year that is over has nothing", () => {
    expect(shiftsForYearFromToday(shifts, 2026, "2027-01-02")).toEqual([]);
  });
});
