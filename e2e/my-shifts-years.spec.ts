// My Shifts: figures for each year the roster runs into, counted from the
// current date (shared/ctoRosterShiftUtils.ts: figureYears, shiftsForYearFromToday).
// This year's run from today to 31 Dec; 2027's are the whole of 2027 (all of it
// is ahead of today). The officer's shifts are put at the very end of 2027 so
// the numbers do not depend on the date the test is run (until 20 Dec 2027).
//
// Needs a running instance and a real admin account — see e2e/README.md.
import { test, expect } from "@playwright/test";
import { USERNAME, PASSWORD } from "./helpers";

test.skip(
  !USERNAME || !PASSWORD,
  "E2E_USERNAME/E2E_PASSWORD not set — see e2e/README.md"
);

test("My Shifts shows 2027's figures, counted from the current date, next to this year's", async ({
  page,
}) => {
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
  const get = async (proc: string) =>
    (
      await (
        await page.request.get(
          `/api/trpc/${proc}?batch=1&input=${encodeURIComponent(JSON.stringify({ "0": { json: null } }))}`
        )
      ).json()
    )[0].result.data.json;

  // A roster entry for the test officer with nothing in 2027 but these.
  const stamp = Date.now();
  await call("ctoRoster.teams.add", { name: `MYSHIFTS ${stamp}` });
  const team = (
    (await get("ctoRoster.teams.list")) as { id: number; name: string }[]
  ).find(t => t.name === `MYSHIFTS ${stamp}`)!;
  const existing = (
    (await get("ctoRoster.members.list")) as { id: number; cin: string }[]
  ).find(m => m.cin === cin);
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
    // Five Days and one Leave day at the end of 2027.
    await call("ctoRoster.roster.bulkUpdate", {
      memberId: member.id,
      dates: [
        "2027-12-20",
        "2027-12-21",
        "2027-12-22",
        "2027-12-23",
        "2027-12-24",
      ],
      shiftCode: "d",
    });
    await call("ctoRoster.roster.bulkUpdate", {
      memberId: member.id,
      dates: ["2027-12-28"],
      shiftCode: "l",
    });

    await page.goto("/cto-roster/my-shifts");
    const cards = page.locator("div.grid.gap-2 > div");
    const figure = async (label: string) =>
      Number(
        (
          await cards
            .filter({ hasText: new RegExp(`^${label}`) })
            .first()
            .innerText()
        )
          .replace(label, "")
          .trim()
      );

    // 2027's figures: Days are On Duty 5, Leave 1, Total 6.
    const thisYear = new Date().getFullYear();
    const group = page.getByRole("group", { name: "Year for the figures" });
    if (thisYear < 2027) {
      await expect(group.getByRole("button")).toHaveText([
        "" + thisYear,
        "2027",
      ]);
      await expect(
        group.getByRole("button", { name: `${thisYear}` })
      ).toHaveAttribute("aria-pressed", "true");
      await expect(
        page.getByText(`Figures: today to 31 Dec ${thisYear}`)
      ).toBeVisible();
      await group.getByRole("button", { name: "2027" }).click();
      await expect(
        page.getByText("Figures: 1 Jan to 31 Dec 2027")
      ).toBeVisible();
    } else {
      // from 1 Jan 2027 this year IS 2027 and there is nothing to pick
      await expect(group).toHaveCount(0);
      await expect(
        page.getByText("Figures: today to 31 Dec 2027")
      ).toBeVisible();
    }
    await expect.poll(() => figure("On Duty")).toBe(5);
    await expect.poll(() => figure("Leave")).toBe(1);
    await expect.poll(() => figure("Total")).toBe(6);
  } finally {
    await call("ctoRoster.members.delete", {
      memberId: member.id,
      deleteShifts: true,
    }).catch(() => null);
    await call("ctoRoster.teams.delete", { teamId: team.id }).catch(() => null);
  }
});
