// One clock per operation: every time on a Hobart operation's running sheet is
// written in Hobart time — the server's stamp for a new row AND the time a Target
// Logger card tap writes — never Perth's or the device's (shared/operationTimeZone.ts).
// A Tasmanian sheet had rows in both Tasmanian and Perth time side by side.
//
// Needs a running instance and a real account — see e2e/README.md.
import { test, expect } from "@playwright/test";
import { USERNAME, PASSWORD } from "./helpers";

test.skip(
  !USERNAME || !PASSWORD,
  "E2E_USERNAME/E2E_PASSWORD not set — see e2e/README.md"
);

const clockIn = (zone: string) => {
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? "0";
  return {
    minutes: (Number(get("hour")) % 24) * 60 + Number(get("minute")),
    date: `${get("year")}-${get("month")}-${get("day")}`,
  };
};
// "02:52 PM" → minutes after midnight
const minutesOf = (t: string) => {
  const m = t.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i)!;
  let h = Number(m[1]) % 12;
  if (m[3].toUpperCase() === "PM") h += 12;
  return h * 60 + Number(m[2]);
};
// distance between two times of day, going round midnight
const apart = (a: number, b: number) => {
  const d = Math.abs(a - b) % 1440;
  return Math.min(d, 1440 - d);
};

test("a Hobart operation's rows are stamped on Hobart's clock, by the server and by a card tap", async ({
  page,
}) => {
  const cin = process.env.E2E_CIN ?? "E2E1";
  await page.goto("/");
  const post = async (path: string, json: unknown) => {
    const r = await page.request.post(`/api/trpc/${path}`, { data: { json } });
    expect(r.ok(), await r.text()).toBeTruthy();
    return (await r.json()).result.data.json;
  };
  const op = await post("operation.create", {
    name: `Hobart clock ${Date.now()}`,
    timeZone: "Australia/Hobart",
  });
  const opId = op.id ?? op.operationId ?? op;
  const hobart = clockIn("Australia/Hobart");
  const target = await post("target.create", {
    operationId: opId,
    name: `CORNELL Clock ${Date.now()}`,
    firstNames: "John",
    surname: "CORNELL",
  });
  const sheet = await post("sheet.create", {
    operationId: opId,
    targetId: target.id ?? target.targetId ?? target,
    sheetDate: hobart.date, // Hobart's today
    sheetCins: [{ cin, hasImages: false, isTeamLeader: true, isAuthor: true }],
  });
  const sheetId = sheet.id ?? sheet.sheetId;

  // 1. The server stamps a row with no time on the operation's clock.
  const first = await post("row.create", {
    sheetId,
    observation:
      "A green BMW X5, bearing TAS registration R45R45 (Vehicle R45R45), arrived at MOSS Hotel - 39 and parked in the driveway.",
  });
  const rows = await page.request.get(
    `/api/trpc/row.list?input=${encodeURIComponent(JSON.stringify({ json: { sheetId } }))}`
  );
  const list = (await rows.json()).result.data.json as {
    id: number;
    time: string | null;
  }[];
  const stamped = list.find(r => r.id === (first.id ?? first))!;
  expect(stamped.time).toBeTruthy();
  expect(
    apart(minutesOf(stamped.time!), clockIn("Australia/Hobart").minutes)
  ).toBeLessThanOrEqual(2);
  // (and it is not Perth's clock — they differ by 3 hours in summer, 2 in winter)
  expect(
    apart(minutesOf(stamped.time!), clockIn("Australia/Perth").minutes)
  ).toBeGreaterThanOrEqual(100);

  // 2. A Target Logger card tap writes the time on the same clock.
  await page.goto(`/sheet/${sheetId}`);
  await page.getByText("Target Logger", { exact: true }).first().click();
  await page
    .getByRole("button", { name: "Tgt to R45R45", exact: true })
    .click();
  const tapped = page
    .locator("tbody tr")
    .filter({ hasText: "walked towards Vehicle R45R45" });
  await expect(tapped).toHaveCount(1);
  const text = await tapped.innerText();
  const m = text.match(/(\d{1,2}:\d{2}\s*(?:AM|PM))/i);
  expect(m, text).toBeTruthy();
  expect(
    apart(minutesOf(m![1]), clockIn("Australia/Hobart").minutes)
  ).toBeLessThanOrEqual(3);
});
