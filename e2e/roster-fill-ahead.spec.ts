// Team Duty Roster "Fill ahead": continuing a team's base shift pattern into a
// new stretch of the roster (shared/rosterPatternContinue.ts). A team of one
// person works Monday to Friday 06:00 with the weekend off for twelve weeks to
// the end of 2026; the pattern is continued from Friday 1 January 2027, only on
// days with no shift, and never over one already entered.
//
// Needs a running instance and a real admin account — see e2e/README.md.
import { test, expect } from "@playwright/test";
import { USERNAME, PASSWORD } from "./helpers";

test.skip(
  !USERNAME || !PASSWORD,
  "E2E_USERNAME/E2E_PASSWORD not set — see e2e/README.md"
);

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000)
    .toISOString()
    .slice(0, 10);
const weekdayOf = (iso: string) =>
  (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0

test("Fill ahead continues a team's pattern from 1 Jan 2027, only on empty days, and is on the audit log", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const cin = process.env.E2E_CIN ?? "E2E1";
  await page.goto("/");
  const call = async (proc: string, input: unknown) => {
    const res = await page.request.post(`/api/trpc/${proc}?batch=1`, {
      data: { "0": { json: input } },
    });
    const body = (await res.json())[0];
    expect(body.error, JSON.stringify(body.error)).toBeUndefined();
    return body.result.data.json;
  };
  const get = async (proc: string, input: unknown = null) => {
    const res = await page.request.get(
      `/api/trpc/${proc}?batch=1&input=${encodeURIComponent(JSON.stringify({ "0": { json: input } }))}`
    );
    return (await res.json())[0].result.data.json;
  };

  // A team of its own (so the real roster's teams are not touched) with the
  // test officer on it.
  const stamp = Date.now();
  const teamName = `FILLAHEAD ${stamp}`;
  await call("ctoRoster.teams.add", { name: teamName });
  const teams = (await get("ctoRoster.teams.list")) as {
    id: number;
    name: string;
  }[];
  const team = teams.find(t => t.name === teamName)!;
  const members = (await get("ctoRoster.members.list")) as {
    id: number;
    cin: string;
  }[];
  const existing = members.find(m => m.cin === cin);
  if (existing)
    await call("ctoRoster.members.delete", {
      memberId: existing.id,
      deleteShifts: true,
    });
  await call("ctoRoster.members.add", { cin, teamId: team.id });
  const member = (
    (await get("ctoRoster.members.list")) as { id: number; cin: string }[]
  ).find(m => m.cin === cin)!;

  try {
    // Twelve weeks of history: Monday–Friday 06:00 (a Day), weekend Rest Day.
    const history: string[] = [];
    for (let i = 84; i >= 1; i--) history.push(addDays("2027-01-01", -i));
    const weekdays = history.filter(d => weekdayOf(d) < 5);
    const weekend = history.filter(d => weekdayOf(d) >= 5);
    await call("ctoRoster.roster.bulkUpdate", {
      memberId: member.id,
      dates: weekdays,
      shiftCode: "d",
      shiftTime: "06:00",
    });
    await call("ctoRoster.roster.bulkUpdate", {
      memberId: member.id,
      dates: weekend,
      shiftCode: "r",
    });
    // A day in the new stretch the person already has: leave on Tue 5 Jan.
    await call("ctoRoster.roster.bulkUpdate", {
      memberId: member.id,
      dates: ["2027-01-05"],
      shiftCode: "l",
    });

    // Preview: nothing is written, and the cycle starts on Friday 1 Jan.
    const range = { fromDate: "2027-01-01", untilDate: "2027-01-17" };
    const preview = await get("ctoRoster.roster.previewContinuePattern", range);
    const mine = preview.teams.find(
      (t: { teamId: number }) => t.teamId === team.id
    );
    expect(mine.cycleDays).toBe(7); // not Team 1 / Team 2
    expect(mine.cycle[0]).toMatchObject({ shiftCode: "d", shiftTime: "06:00" });
    expect(mine.cycle[1].shiftCode).toBe("r"); // Sat 2 Jan
    expect(mine.cycle[2].shiftCode).toBe("r"); // Sun 3 Jan
    expect(mine.keptExisting).toBe(1); // the leave
    expect(mine.toWrite).toBe(16); // 17 days less the leave
    const before = (await get("ctoRoster.roster.getRange", {
      startDate: "2027-01-01",
      endDate: "2027-01-17",
    })) as { shifts?: unknown[] } | unknown[];
    const rowsBefore = Array.isArray(before) ? before : (before.shifts ?? []);
    expect(
      (rowsBefore as { memberId: number }[]).filter(
        s => s.memberId === member.id
      )
    ).toHaveLength(1); // only the leave

    // Apply to this team only.
    const applied = await call("ctoRoster.roster.continuePattern", {
      ...range,
      teamIds: [team.id],
    });
    expect(applied.written).toBe(16);
    const after = (await get("ctoRoster.roster.getRange", {
      startDate: "2027-01-01",
      endDate: "2027-01-17",
    })) as { shifts?: unknown[] } | unknown[];
    const rows = (Array.isArray(after) ? after : (after.shifts ?? [])) as {
      memberId: number;
      shiftDate: string;
      shiftCode: string;
    }[];
    const byDate = new Map(
      rows.filter(r => r.memberId === member.id).map(r => [r.shiftDate, r])
    );
    expect(byDate.size).toBe(17);
    expect(byDate.get("2027-01-01")?.shiftCode).toBe("d"); // Fri
    expect(byDate.get("2027-01-02")?.shiftCode).toBe("r"); // Sat
    expect(byDate.get("2027-01-04")?.shiftCode).toBe("d"); // Mon
    expect(byDate.get("2027-01-05")?.shiftCode).toBe("l"); // the leave, kept
    expect(byDate.get("2027-01-09")?.shiftCode).toBe("r");
    expect(byDate.get("2027-01-15")?.shiftCode).toBe("d"); // Fri

    // Running it again writes nothing: every day now has a shift.
    const again = await call("ctoRoster.roster.continuePattern", {
      ...range,
      teamIds: [team.id],
    });
    expect(again.written).toBe(0);

    // Outside the roster is refused.
    const res = await page.request.post(
      "/api/trpc/ctoRoster.roster.continuePattern?batch=1",
      {
        data: {
          "0": {
            json: {
              fromDate: "2030-01-01",
              untilDate: "2030-02-01",
              teamIds: [team.id],
            },
          },
        },
      }
    );
    expect((await res.json())[0].error).toBeTruthy();

    // It is on the roster audit log, with the team and dates.
    const log = (await get("ctoRoster.audit.list", { limit: 50 })) as
      | { action: string; detail: string | null }[]
      | { entries?: { action: string; detail: string | null }[] };
    const entries = Array.isArray(log) ? log : (log.entries ?? []);
    expect(
      entries.some(
        e =>
          e.action === "continue_pattern" &&
          (e.detail ?? "").includes(teamName) &&
          (e.detail ?? "").includes("2027-01-01")
      )
    ).toBe(true);

    // The dialog: the toolbar button opens it and the preview shows this team.
    await page.goto("/cto-roster");
    await page.getByRole("button", { name: "Fill ahead" }).click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Fill ahead" })
    ).toBeVisible();
    await dialog
      .getByRole("button", { name: "Show what it would fill" })
      .click();
    await expect(dialog.getByText(teamName)).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();

    // On a phone the four tools are an equal 2 × 2.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/cto-roster");
    const boxes = await Promise.all(
      ["Today", "Bulk Edit", "Bulk Copy", "Fill ahead"].map(name =>
        page.getByRole("button", { name, exact: true }).boundingBox()
      )
    );
    const [today, edit, copy, fill] = boxes;
    expect(Math.abs(today!.width - edit!.width)).toBeLessThan(2);
    expect(Math.abs(copy!.width - fill!.width)).toBeLessThan(2);
    expect(Math.abs(today!.width - fill!.width)).toBeLessThan(2);
    expect(Math.abs(today!.y - edit!.y)).toBeLessThan(2);
    expect(Math.abs(copy!.y - fill!.y)).toBeLessThan(2);
    expect(copy!.y).toBeGreaterThan(today!.y + 20);
  } finally {
    await call("ctoRoster.members.delete", {
      memberId: member.id,
      deleteShifts: true,
    }).catch(() => null);
    await call("ctoRoster.teams.delete", { teamId: team.id }).catch(() => null);
  }
});
