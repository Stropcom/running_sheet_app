import { describe, expect, it } from "vitest";
import {
  OPERATION_TIME_ZONES,
  clockIn,
  isOperationTimeZone,
  operationTimeZoneOf,
  operationZoneForDevice,
  timeText,
  timeZoneForState,
  todayIn,
} from "@shared/operationTimeZone";
import { perthMinutesAndDate, rowTimeForNewRow } from "@shared/rowTime";

// 29 Nov 2026, 14:52 in Hobart (AEDT, UTC+11) = 11:52 in Perth (AWST, UTC+8):
// the two clocks the Tasmania sheet mixed.
const INSTANT = new Date("2026-11-29T03:52:00Z");

describe("one clock per operation (Tasmania and Perth times were mixed)", () => {
  it("the same instant reads differently on each operation's clock", () => {
    expect(timeText(clockIn(INSTANT, "Australia/Hobart").minutes)).toBe(
      "02:52 PM"
    );
    expect(timeText(clockIn(INSTANT, "Australia/Perth").minutes)).toBe(
      "11:52 AM"
    );
  });

  it("a new row is stamped from the operation's clock, whichever clock the server runs on", () => {
    const hobart = rowTimeForNewRow({
      now: INSTANT,
      sheetDate: "2026-11-29",
      timeZone: "Australia/Hobart",
    });
    expect(hobart.time).toBe("02:52 PM");
    expect(hobart.stamped).toBe(true);
    // no zone given (every operation made before zones existed): Perth, as before
    const perth = rowTimeForNewRow({ now: INSTANT, sheetDate: "2026-11-29" });
    expect(perth.time).toBe("11:52 AM");
  });

  it("'today' is the operation's date: after midnight in Hobart it is already tomorrow", () => {
    const late = new Date("2026-11-29T15:30:00Z"); // 23:30 Perth, 02:30 Hobart next day
    expect(todayIn(late, "Australia/Perth")).toBe("2026-11-29");
    expect(todayIn(late, "Australia/Hobart")).toBe("2026-11-30");
    // a sheet dated for Hobart's today gets a time; one dated for the Perth day does not
    expect(
      rowTimeForNewRow({
        now: late,
        sheetDate: "2026-11-30",
        timeZone: "Australia/Hobart",
      }).stamped
    ).toBe(true);
    expect(
      rowTimeForNewRow({
        now: late,
        sheetDate: "2026-11-29",
        timeZone: "Australia/Hobart",
      }).stamped
    ).toBe(false);
  });

  it("daylight saving is followed: Hobart is +10 in winter, +11 in summer; Perth never moves", () => {
    const winter = new Date("2026-06-15T02:00:00Z");
    expect(clockIn(winter, "Australia/Hobart").hour).toBe(12);
    expect(clockIn(winter, "Australia/Perth").hour).toBe(10);
    const summer = new Date("2026-12-15T02:00:00Z");
    expect(clockIn(summer, "Australia/Hobart").hour).toBe(13);
    expect(clockIn(summer, "Australia/Perth").hour).toBe(10);
    // Queensland has no daylight saving
    expect(clockIn(summer, "Australia/Brisbane").hour).toBe(12);
  });

  it("a given time is never replaced", () => {
    expect(
      rowTimeForNewRow({
        now: INSTANT,
        sheetDate: "2026-11-29",
        time: "09:00 AM",
        timeMinutes: 540,
        timeZone: "Australia/Hobart",
      })
    ).toMatchObject({ time: "09:00 AM", stamped: false });
  });

  it("perthMinutesAndDate keeps working for callers that only know Perth", () => {
    expect(perthMinutesAndDate(INSTANT)).toEqual({
      minutes: 11 * 60 + 52,
      dateISO: "2026-11-29",
    });
    expect(perthMinutesAndDate(INSTANT, "Australia/Hobart").minutes).toBe(
      14 * 60 + 52
    );
  });
});

describe("the zones an operation can have", () => {
  it("every State and Territory has a zone", () => {
    expect(
      (["WA", "NSW", "VIC", "QLD", "SA", "TAS", "NT", "ACT"] as const).map(
        timeZoneForState
      )
    ).toEqual([
      "Australia/Perth",
      "Australia/Sydney",
      "Australia/Melbourne",
      "Australia/Brisbane",
      "Australia/Adelaide",
      "Australia/Hobart",
      "Australia/Darwin",
      "Australia/Sydney",
    ]);
    expect(OPERATION_TIME_ZONES.map(z => z.id)).toEqual(
      expect.arrayContaining(["Australia/Hobart", "Australia/Darwin"])
    );
  });

  it("only our zones are accepted; anything else falls back to Perth", () => {
    expect(isOperationTimeZone("Australia/Hobart")).toBe(true);
    expect(isOperationTimeZone("Europe/London")).toBe(false);
    expect(isOperationTimeZone(undefined)).toBe(false);
    expect(operationTimeZoneOf("Australia/Hobart")).toBe("Australia/Hobart");
    expect(operationTimeZoneOf("Europe/London")).toBe("Australia/Perth");
    expect(operationTimeZoneOf(null)).toBe("Australia/Perth");
  });

  it("a device on an Australian clock starts a new operation on it", () => {
    expect(operationZoneForDevice("Australia/Hobart")).toBe("Australia/Hobart");
    expect(operationZoneForDevice("Australia/Tasmania")).toBe(
      "Australia/Hobart"
    );
    expect(operationZoneForDevice("Australia/Canberra")).toBe(
      "Australia/Sydney"
    );
    expect(operationZoneForDevice("Australia/Broken_Hill")).toBe(
      "Australia/Adelaide"
    );
    expect(operationZoneForDevice("Europe/London")).toBeNull();
    expect(operationZoneForDevice(undefined)).toBeNull();
  });
});
