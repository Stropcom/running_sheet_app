import { describe, expect, it } from "vitest";
import { format } from "date-fns";
import { ROSTER_END, ROSTER_START } from "../shared/ctoRosterShiftUtils";
import {
  ALL_DATES,
  MONTHS,
  TOTAL_DAYS,
} from "../client/src/pages/CtoRoster/rosterPage/gridConstants";

// The roster ended on 31 Dec 2026 and its month list was written by hand, so
// both had to be edited together — and nothing said so until the grid ran out
// of days (a CI test failed on 19 Dec; the roster would have been empty on
// 1 Jan). The month list is now built from the range; these keep it so.
describe("the Team Duty Roster's date range", () => {
  it("runs from 18 May 2026 to the end of 2027", () => {
    expect(ROSTER_START).toBe("2026-05-18");
    expect(ROSTER_END).toBe("2027-12-31");
    expect(format(ALL_DATES[0], "yyyy-MM-dd")).toBe(ROSTER_START);
    expect(format(ALL_DATES[TOTAL_DAYS - 1], "yyyy-MM-dd")).toBe(ROSTER_END);
    expect(TOTAL_DAYS).toBe(593);
  });

  it("has a month for every day it shows, in order, once each", () => {
    expect(MONTHS[0]).toBe("May 2026");
    expect(MONTHS[MONTHS.length - 1]).toBe("Dec 2027");
    expect(MONTHS).toHaveLength(20);
    expect(new Set(MONTHS).size).toBe(MONTHS.length);
    for (const d of ALL_DATES) expect(MONTHS).toContain(format(d, "MMM yyyy"));
  });
});
