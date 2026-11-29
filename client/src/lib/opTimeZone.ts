// The clock the page is working on: the time zone of the operation whose
// running sheet is open (shared/operationTimeZone.ts). Every "Now" button, new
// row, "today" and time shown on a sheet reads it from here, so a Hobart
// operation is written in Hobart time on every device — a laptop in Perth, a
// phone with the wrong zone, or the server (which stamps rows from the same
// zone) — and never in whatever the device's own clock says.
import { useEffect } from "react";
import {
  DEFAULT_OPERATION_TIME_ZONE,
  clockIn,
  operationTimeZoneOf,
  operationZoneForDevice,
  todayIn,
  timeText,
} from "@shared/operationTimeZone";
import { trpc } from "@/lib/trpc";

/** The Australian zone this device's own clock is on, or Perth when it is not
 * on one. Used only where no operation is known yet (a new operation, an
 * offline draft, the Map before a sheet is chosen) — an operation's own zone
 * always wins over it. */
export function deviceOperationTimeZone(): string {
  try {
    return (
      operationZoneForDevice(
        Intl.DateTimeFormat().resolvedOptions().timeZone
      ) ?? DEFAULT_OPERATION_TIME_ZONE
    );
  } catch {
    return DEFAULT_OPERATION_TIME_ZONE;
  }
}

let active: string = deviceOperationTimeZone();

/** Sets the zone the page writes in; with none, the device's own (Australian)
 * zone, else Perth. */
export function setActiveTimeZone(timeZone: string | null | undefined): void {
  active = timeZone ? operationTimeZoneOf(timeZone) : deviceOperationTimeZone();
}

export function getActiveTimeZone(): string {
  return active;
}

/** Makes `operationId`'s zone the active one while this page is open, and says
 * what it is. The operation is read once and cached by the query client. */
export function useActiveTimeZone(
  operationId: number | null | undefined
): string {
  const { data } = trpc.operation.get.useQuery(
    { id: operationId ?? 0 },
    { enabled: !!operationId }
  );
  const zone = operationTimeZoneOf(data?.timeZone);
  // Set while rendering too, so the first values this page computes ("today"
  // for a new sheet) already use it; the effect re-asserts it after a page
  // that is closing has handed the zone back to the device's.
  setActiveTimeZone(operationId ? zone : null);
  useEffect(() => {
    setActiveTimeZone(operationId ? zone : null);
    return () => setActiveTimeZone(null);
  }, [operationId, zone]);
  return zone;
}

/** The wall clock on the operation's clock right now — what "Now" fills in. */
export function nowOnOperationClock(at: Date = new Date()): {
  hour12: string;
  minute: string;
  period: "AM" | "PM";
  minutes: number;
  text: string;
} {
  const c = clockIn(at, active);
  const h12 = c.hour % 12 === 0 ? 12 : c.hour % 12;
  return {
    hour12: String(h12),
    minute: String(c.minute).padStart(2, "0"),
    period: c.hour < 12 ? "AM" : "PM",
    minutes: c.minutes,
    text: timeText(c.minutes),
  };
}

/** Today's date (YYYY-MM-DD) on the operation's clock. */
export function todayOnOperationClock(at: Date = new Date()): string {
  return todayIn(at, active);
}
