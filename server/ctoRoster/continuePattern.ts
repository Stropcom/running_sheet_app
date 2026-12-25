// Part of the Team Duty Roster queries (server/ctoRoster.ts): "Fill ahead" —
// continuing each team's base shift pattern into a new stretch of the roster.
// The rule is shared/rosterPatternContinue.ts (pure, tested); this reads each
// team's recent shifts, asks the rule what to write, and writes only the days
// that have no shift yet. See docs/features/access-admin-and-security.md.

import { and, gte, inArray, lte, sql } from "drizzle-orm";
import { getDb } from "../db";
import { ctoRosterShifts } from "../../drizzle/schema";
import { getAllCtoRosterMembers, getAllCtoRosterTeams } from "./liveRoster";
import {
  addDaysISO,
  cycleDaysForTeam,
  deriveTeamCycle,
  fillsForMember,
  type CycleSlot,
} from "../../shared/rosterPatternContinue";

/** How far back a team's pattern is read from: twelve weeks — six turns of a
 * two-week cycle, twelve of a one-week cycle — so a few days of leave in the
 * sample never decide a day of the pattern. */
export const DEFAULT_PATTERN_LOOKBACK_DAYS = 84;

export interface ContinuePatternTeam {
  teamId: number;
  teamName: string;
  cycleDays: number;
  memberCount: number;
  /** The cycle read from the team's last weeks, day 0 being `fromDate`. */
  cycle: (CycleSlot | null)[];
  /** Shifts that would be written, across the team's members. */
  toWrite: number;
  /** Days left alone because the person already has a shift on them. */
  keptExisting: number;
}

export interface ContinuePatternPreview {
  fromDate: string;
  untilDate: string;
  lookbackDays: number;
  teams: ContinuePatternTeam[];
}

type Plan = ContinuePatternPreview & {
  writes: {
    memberId: number;
    shiftDate: string;
    code: string;
    time: string | null;
  }[];
  writesByTeam: Map<number, number>;
};

async function planContinue(args: {
  fromDate: string;
  untilDate: string;
  lookbackDays?: number;
  teamIds?: number[];
}): Promise<Plan> {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  const lookbackDays = args.lookbackDays ?? DEFAULT_PATTERN_LOOKBACK_DAYS;
  const { fromDate, untilDate } = args;
  if (untilDate < fromDate)
    throw new Error("The end date is before the start date.");
  const teams = (await getAllCtoRosterTeams()).filter(
    t => !args.teamIds || args.teamIds.includes(t.id)
  );
  const members = await getAllCtoRosterMembers();
  const memberIds = members
    .filter(m => teams.some(t => t.id === m.teamId))
    .map(m => m.id);
  const shifts = memberIds.length
    ? await db
        .select()
        .from(ctoRosterShifts)
        .where(
          and(
            inArray(ctoRosterShifts.memberId, memberIds),
            gte(ctoRosterShifts.shiftDate, addDaysISO(fromDate, -lookbackDays)),
            lte(ctoRosterShifts.shiftDate, untilDate)
          )
        )
    : [];
  const writes: Plan["writes"] = [];
  const writesByTeam = new Map<number, number>();
  const out: ContinuePatternTeam[] = [];
  for (const team of teams) {
    const mine = members.filter(m => m.teamId === team.id);
    if (mine.length === 0) continue;
    const mineIds = new Set(mine.map(m => m.id));
    const teamShifts = shifts.filter(s => mineIds.has(s.memberId));
    const cycleDays = cycleDaysForTeam(team.name);
    const cycle = deriveTeamCycle({
      fromDate,
      cycleDays,
      lookbackDays,
      shifts: teamShifts,
    });
    let toWrite = 0;
    let keptExisting = 0;
    for (const member of mine) {
      const existing = new Set(
        teamShifts
          .filter(
            s =>
              s.memberId === member.id &&
              s.shiftCode !== "" &&
              s.shiftDate >= fromDate &&
              s.shiftDate <= untilDate
          )
          .map(s => s.shiftDate)
      );
      keptExisting += existing.size;
      for (const f of fillsForMember({
        fromDate,
        untilDate,
        cycle,
        existingDates: existing,
      })) {
        writes.push({
          memberId: member.id,
          shiftDate: f.shiftDate,
          code: f.shiftCode,
          time: f.shiftTime,
        });
        toWrite++;
      }
    }
    writesByTeam.set(team.id, toWrite);
    out.push({
      teamId: team.id,
      teamName: team.name,
      cycleDays,
      memberCount: mine.length,
      cycle,
      toWrite,
      keptExisting,
    });
  }
  return {
    fromDate,
    untilDate,
    lookbackDays,
    teams: out,
    writes,
    writesByTeam,
  };
}

/** What "Fill ahead" would write, per team — nothing is changed. */
export async function previewCtoRosterContinuePattern(args: {
  fromDate: string;
  untilDate: string;
  lookbackDays?: number;
}): Promise<ContinuePatternPreview> {
  const { writes: _w, writesByTeam: _b, ...preview } = await planContinue(args);
  return preview;
}

/**
 * Writes the base pattern for the chosen teams from `fromDate` to `untilDate`,
 * on days the person has no shift on. Returns what was written per team.
 */
export async function applyCtoRosterContinuePattern(
  args: {
    fromDate: string;
    untilDate: string;
    teamIds: number[];
    lookbackDays?: number;
  },
  updatedBy?: number
): Promise<{
  written: number;
  teams: { teamId: number; teamName: string; written: number }[];
  fromDate: string;
  untilDate: string;
}> {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  const plan = await planContinue(args);
  const CHUNK = 500;
  for (let i = 0; i < plan.writes.length; i += CHUNK) {
    const rows = plan.writes.slice(i, i + CHUNK).map(w => ({
      memberId: w.memberId,
      shiftDate: w.shiftDate,
      shiftCode: w.code,
      shiftTime: w.time,
      updatedBy,
    }));
    await db
      .insert(ctoRosterShifts)
      .values(rows)
      .onDuplicateKeyUpdate({
        set: {
          shiftCode: sql`VALUES(shiftCode)`,
          shiftTime: sql`VALUES(shiftTime)`,
          updatedBy: sql`VALUES(updatedBy)`,
          taskingRevert: null,
        },
      });
  }
  return {
    written: plan.writes.length,
    teams: plan.teams.map(t => ({
      teamId: t.teamId,
      teamName: t.teamName,
      written: plan.writesByTeam.get(t.teamId) ?? 0,
    })),
    fromDate: plan.fromDate,
    untilDate: plan.untilDate,
  };
}
