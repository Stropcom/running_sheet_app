import { describe, expect, it } from "vitest";
import {
  continuedOccupantWording,
  soleDriverWording,
} from "@shared/vehicleCardWording";
import { extractOccupantNames } from "@shared/occupantNames";
import { scanWalkEvents, vehicleOccupants } from "@shared/walkEventPatterns";
import { seatedOccupantWording } from "@shared/vehicleSeats";
import { computePendingVehicleArrivals } from "./db";

// The vehicle was found parked and unattended; HOGAN walked to it.
const ROWS = [
  "Vehicle 1FAT004 parked and unattended at 5 Hulme Court, in the vicinity of 5 Hulme Court.",
  "HOGAN exited 5 Hulme Court and walked towards Vehicle 1FAT004.",
].map((observation, i) => ({ id: i + 1, sheetId: 1, observation }));

describe("a lone person in a vehicle nobody was seen in is the driver and sole occupant", () => {
  it("is worded as the DSO chip words it", () => {
    expect(soleDriverWording({ occupants: ["HOGAN"], unattended: true })).toBe(
      "HOGAN driver and sole occupant"
    );
    // a vehicle known only from someone getting in
    expect(
      soleDriverWording({
        occupants: ["HOGAN"],
        unattended: false,
        noArrival: true,
      })
    ).toBe("HOGAN driver and sole occupant");
  });

  it("says nothing when it cannot be said: anyone else in it, or it arrived with people", () => {
    expect(
      soleDriverWording({ occupants: ["HOGAN", "JONES"], unattended: true })
    ).toBeNull();
    expect(soleDriverWording({ occupants: [], unattended: true })).toBeNull();
    // arrived with its own occupant wording (not unattended): that wording stands
    expect(
      soleDriverWording({ occupants: ["HOGAN"], unattended: false })
    ).toBeNull();
    expect(
      soleDriverWording({ occupants: ["HOGAN"], unattended: undefined })
    ).toBeNull();
  });

  it("the unattended vehicle's own row is read as unattended, and HOGAN is the one in it", () => {
    const arrivals = computePendingVehicleArrivals(ROWS);
    const v = arrivals.find(a => a.rego === "1FAT004")!;
    expect(v.unattended).toBe(true);
    const scan = scanWalkEvents(ROWS);
    const self = {
      rego: "1FAT004",
      rowId: v.rowId,
      names: extractOccupantNames(v.occupantDesc),
    };
    const occupants = vehicleOccupants(self, [], scan.placements, [self]);
    expect(occupants).toEqual(["HOGAN"]);
    expect(
      seatedOccupantWording({
        desc: v.occupantDesc,
        descRowId: v.rowId,
        rego: "1FAT004",
        occupants,
        placements: scan.placements,
      })
    ).toBeNull(); // no seat was stated, so the seats rule has nothing to say
    expect(soleDriverWording({ occupants, unattended: v.unattended })).toBe(
      "HOGAN driver and sole occupant"
    );
  });

  it("the arrival's own wording is never replaced", () => {
    const rows = [
      "Vehicle 1FAT004, MENON driver and sole occupant, arrived at 5 Hulme Court and parked in the driveway.",
    ].map((observation, i) => ({ id: i + 1, sheetId: 1, observation }));
    const v = computePendingVehicleArrivals(rows)[0];
    expect(v.unattended).toBeFalsy();
    expect(
      soleDriverWording({ occupants: ["MENON"], unattended: v.unattended })
    ).toBeNull();
    expect(
      continuedOccupantWording({
        rego: "1FAT004",
        arrivalDesc: v.occupantDesc,
        arrivalRowId: v.rowId,
        onFootElsewhere: [],
        insideThisAddress: [],
        placements: [],
        allVehicleRows: [],
      })
    ).toBe("MENON driver and sole occupant");
  });
});
