import { describe, expect, it } from "vitest";
import { notLocatedOptions } from "@shared/vehicleCardWording";
import { extractOccupantNames } from "@shared/occupantNames";
import { locateTargetFromPending } from "@shared/targetPosition";
import { scanWalkEvents } from "@shared/walkEventPatterns";
import {
  computePendingVehicleArrivals,
  computePendingVehicleDepartures,
} from "./db";

const person = { kind: "person", token: "Cornell" } as any;
const vehicle = { kind: "vehicle", token: "1ABC123" } as any;

// The two real Tasmania rows: nothing names CORNELL, two vehicles are parked at
// MOSS Hotel - 39.
const ROWS = [
  "A black Land Rover Defender 4WD, bearing TAS registration 3DFA45 (Vehicle 3DFA45), park and unattended on Salamanca Place, in the vicinity of MOSS Hotel - 39.",
  "A green BMW X5, bearing TAS registration R45R45 (Vehicle R45R45), arrived at MOSS Hotel - 39 and parked in the driveway.",
].map((observation, i) => ({ id: i + 1, sheetId: 1, observation }));

const parkedOf = (rows: typeof ROWS) =>
  computePendingVehicleArrivals(rows).map(a => ({
    rego: a.rego,
    address: a.address,
  }));

describe("notLocatedOptions — the target may walk away or to a parked vehicle", () => {
  it("offers Walked away and a Tgt button for each parked vehicle", () => {
    const parked = parkedOf(ROWS);
    expect(parked.map(p => p.rego).sort()).toEqual(["3DFA45", "R45R45"]);
    const o = notLocatedOptions({ code: "CORNELL", target: person, parked });
    expect(o.map(x => x.label)).toEqual([
      "Walked away",
      expect.stringMatching(/^Tgt to /),
      expect.stringMatching(/^Tgt to /),
    ]);
    expect(o[0].text).toBe("CORNELL exited MOSS Hotel - 39 and walked ");
    const bmw = o.find(x => x.label === "Tgt to R45R45")!;
    expect(bmw.text).toBe(
      "CORNELL exited MOSS Hotel - 39 and walked towards Vehicle R45R45."
    );
  });

  it("is only for a person target, and only when a vehicle is parked", () => {
    const parked = parkedOf(ROWS);
    expect(
      notLocatedOptions({ code: "CORNELL", target: vehicle, parked })
    ).toEqual([]);
    expect(
      notLocatedOptions({ code: "CORNELL", target: null, parked })
    ).toEqual([]);
    expect(
      notLocatedOptions({ code: "CORNELL", target: person, parked: [] })
    ).toEqual([]);
    expect(
      notLocatedOptions({
        code: "CORNELL",
        target: person,
        parked: [{ rego: "1ABC123", address: "" }],
      })
    ).toEqual([]);
  });

  it("vehicles at two places get a Left <place> for each, and a vehicle is offered once", () => {
    const o = notLocatedOptions({
      code: "CORNELL",
      target: person,
      parked: [
        { rego: "1ABC123", address: "12 Smith Street" },
        { rego: "1ABC123", address: "12 Smith Street" },
        { rego: "1XYZ999", address: "5 Brown Road" },
      ],
    });
    expect(o.map(x => x.label)).toEqual([
      "Left 12 Smith Street",
      "Left 5 Brown Road",
      "Tgt to 1ABC123",
      "Tgt to 1XYZ999",
    ]);
  });

  it("tapping Tgt to … places him heading for that vehicle, and the logger reads it", () => {
    const o = notLocatedOptions({
      code: "CORNELL",
      target: person,
      parked: parkedOf(ROWS),
    });
    const tap = o.find(x => x.label === "Tgt to R45R45")!;
    const rows = [...ROWS, { id: 3, sheetId: 1, observation: tap.text }];
    const walk = scanWalkEvents(rows);
    const position = locateTargetFromPending({
      subject: { kind: "person", token: "CORNELL" } as any,
      arrivals: computePendingVehicleArrivals(rows),
      departures: computePendingVehicleDepartures(rows),
      walkIns: walk.walkIns,
      headingTo: walk.headingTo,
      placements: walk.placements,
      extractNames: extractOccupantNames,
    });
    expect(position).not.toBeNull();
    expect(JSON.stringify(position)).toMatch(/R45R45/);
  });

  it("tapping Walked away puts him on foot from the place", () => {
    const o = notLocatedOptions({
      code: "CORNELL",
      target: person,
      parked: parkedOf(ROWS),
    });
    const rows = [
      ...ROWS,
      { id: 3, sheetId: 1, observation: o[0].text + "along Salamanca Place." },
    ];
    const walk = scanWalkEvents(rows);
    const position = locateTargetFromPending({
      subject: { kind: "person", token: "CORNELL" } as any,
      arrivals: computePendingVehicleArrivals(rows),
      departures: computePendingVehicleDepartures(rows),
      walkIns: walk.walkIns,
      headingTo: walk.headingTo,
      placements: walk.placements,
      extractNames: extractOccupantNames,
    });
    expect(position).not.toBeNull();
    expect(JSON.stringify(position)).toMatch(/MOSS Hotel - 39/);
  });
});
