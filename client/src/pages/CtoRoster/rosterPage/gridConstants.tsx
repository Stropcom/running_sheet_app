// Part of the Team Duty Roster page (client/src/pages/CtoRoster/RosterPage.tsx): the grid's dates and sizes.
// Moved out of that file unchanged — only imports and `export` keywords differ; see
// docs/features/dev-and-ops.md (Big-file plan, phase 3).

import { ROSTER_START, ROSTER_END } from "@shared/ctoRosterShiftUtils";
import {
  eachDayOfInterval,
  eachMonthOfInterval,
  format,
  parseISO,
} from "date-fns";

export const ROSTER_START_DATE = parseISO(ROSTER_START);
export const ROSTER_END_DATE = parseISO(ROSTER_END);
// "May 2026" … from the roster's first month to its last, written the way the
// grid names a visible month. Built from the range (it was a hand-written list
// that had to be edited with ROSTER_END and ended with the year).
export const MONTHS = eachMonthOfInterval({
  start: ROSTER_START_DATE,
  end: ROSTER_END_DATE,
}).map(d => format(d, "MMM yyyy"));
export const ALL_DATES = eachDayOfInterval({
  start: ROSTER_START_DATE,
  end: ROSTER_END_DATE,
});
export const TOTAL_DAYS = ALL_DATES.length;

/** Empty space standing in for date columns that are not drawn. */
export function DateSpacer({ width }: { width: number | null }) {
  return width === null ? null : (
    <div aria-hidden style={{ width, flexShrink: 0 }} />
  );
}
export const COL_WIDTH = 68; // px per date column
export const NAME_COL_WIDTH = 152; // px for frozen name column
export const ROW_HEIGHT = 48; // px per member row
export const HEADER_HEIGHT = 44;
