import { describe, expect, it } from "vitest";
import {
  checkedInPlace,
  cleanWalkerNames,
  scanWalkEvents,
} from "@shared/walkEventPatterns";

const rowsOf = (...obs: string[]) =>
  obs.map((observation, i) => ({ id: i + 1, sheetId: 1, observation }));

const DEPARTED =
  "Vehicle 1TDM414, HADDAD driver and UM1 front passenger, departed Wadjuk Car Park and continued via:";
const ARRIVED =
  "Vehicle 1TDM414, HADDAD driver and UM1 front passenger, arrived at Crown Towers Perth, BURSWOOD WA (Crown Towers Perth) and stopped in the valet parking.\n\nHADDAD and UM1 exited the vehicle, entered Crown Towers Perth and continued out of sight.";
const CHECKED_IN =
  "HADDAD and UM1 checked into the Crown Towers Perth, entered the elevators, and continued out of sight.";

describe("'checked into <building>' then a lift: still inside the building", () => {
  it("the real sheet: after the elevators they are still inside Crown Towers Perth, one card, clean names", () => {
    const { walkIns } = scanWalkEvents(rowsOf(DEPARTED, ARRIVED, CHECKED_IN));
    expect(walkIns).toHaveLength(1);
    expect(walkIns[0]).toMatchObject({
      names: "HADDAD and UM1",
      location: "Crown Towers Perth",
    });
  });

  it("the row on its own (nothing logged before it) puts them in the building, not in 'the elevators'", () => {
    const { walkIns } = scanWalkEvents(rowsOf(CHECKED_IN));
    expect(walkIns).toHaveLength(1);
    expect(walkIns[0]).toMatchObject({
      names: "HADDAD and UM1",
      location: "Crown Towers Perth",
    });
  });

  it("whichever order the rows are read in, there is no leftover 'elevators' card", () => {
    const { walkIns } = scanWalkEvents(rowsOf(CHECKED_IN, ARRIVED));
    expect(walkIns.map(w => w.location)).toEqual(["Crown Towers Perth"]);
    expect(walkIns[0].names).toBe("HADDAD and UM1");
  });

  it("they are placed inside Crown Towers Perth", () => {
    const { placements } = scanWalkEvents(rowsOf(CHECKED_IN));
    expect(placements.filter(p => p.inside).map(p => [p.name, p.at])).toEqual([
      ["HADDAD", "Crown Towers Perth"],
      ["UM1", "Crown Towers Perth"],
    ]);
  });
});

describe("the words 'checked in'", () => {
  it("are not part of the people's names", () => {
    expect(
      cleanWalkerNames("HADDAD and UM1 checked into the Crown Towers Perth,")
    ).toBe("HADDAD and UM1");
    expect(cleanWalkerNames("HADDAD and UM1 checked in and")).toBe(
      "HADDAD and UM1"
    );
    expect(cleanWalkerNames("SANTOS and JONES")).toBe("SANTOS and JONES");
  });

  it("name the place only when a named place follows", () => {
    expect(
      checkedInPlace("HADDAD and UM1 checked into the Crown Towers Perth,")
    ).toBe("Crown Towers Perth");
    expect(checkedInPlace("SANTOS checked in at Hilton Perth")).toBe(
      "Hilton Perth"
    );
    expect(checkedInPlace("SANTOS checked in,")).toBeNull();
    expect(checkedInPlace("SANTOS checked in at reception")).toBeNull();
    expect(checkedInPlace("SANTOS walked")).toBeNull();
  });
});
