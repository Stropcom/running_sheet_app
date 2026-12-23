import { describe, expect, it } from "vitest";
import { shiftsRemainingThisYear } from "../shared/ctoRosterShiftUtils";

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
