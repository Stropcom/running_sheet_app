// The Target Logger's vehicle card: the buttons are named "Tgt to <rego>" and
// "<rego> Depart", and a depart pressed while the driver is still logged inside
// the address carries on from how the vehicle arrived instead of "unseen
// occupant/s" (shared/vehicleCardWording.ts).
//
// Needs a running instance and a real account — see e2e/README.md.
import { test, expect } from "@playwright/test";
import { USERNAME, PASSWORD } from "./helpers";

test.skip(
  !USERNAME || !PASSWORD,
  "E2E_USERNAME/E2E_PASSWORD not set — see e2e/README.md"
);

test("Tgt to <rego>, <rego> Depart, and a depart with the driver inside carries on from the arrival", async ({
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
    name: `Vehicle card ${Date.now()}`,
  });
  const opId = op.id ?? op.operationId ?? op;
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Australia/Perth",
  });
  // A person target, so SANTOS is "Tgt".
  const target = await post("target.create", {
    operationId: opId,
    name: `SANTOS Vehicle ${Date.now()}`,
    firstNames: "Miguel",
    surname: "SANTOS",
  });
  const sheet = await post("sheet.create", {
    operationId: opId,
    targetId: target.id ?? target.targetId ?? target,
    sheetDate: today,
    sheetCins: [{ cin, hasImages: false, isTeamLeader: true, isAuthor: true }],
  });
  const sheetId = sheet.id ?? sheet.sheetId;
  const row = (observation: string) =>
    post("row.create", { sheetId, observation });
  await row(
    "Vehicle 1EMB303, SANTOS driver and sole occupant, arrived at 45 Haselmere Circus, ROCKINGHAM WA (45 Haselmere Circus) and parked in the driveway."
  );
  await row(
    "SANTOS exited the vehicle, entered 45 Haselmere Circus and continued out of sight."
  );
  await page.goto(`/sheet/${sheetId}`);
  await page.getByText("Target Logger", { exact: true }).first().click();

  // The buttons.
  await expect(
    page.getByRole("button", { name: "Tgt to 1EMB303", exact: true })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Walked to Vehicle", exact: true })
  ).toHaveCount(0);
  const depart = page.getByRole("button", {
    name: "1EMB303 Depart",
    exact: true,
  });
  await expect(depart).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Vehicle Depart", exact: true })
  ).toHaveCount(0);

  // Depart without "Tgt to" first: the row carries on from the arrival.
  await depart.click();
  const departed = page
    .locator("tbody tr")
    .filter({ hasText: "departed 45 Haselmere Circus" });
  await expect(departed).toHaveCount(1);
  await expect(departed).toContainText(
    "Vehicle 1EMB303, SANTOS driver and sole occupant, departed"
  );
  await expect(departed).not.toContainText("unseen occupant");
});

test("Left address writes 'SANTOS exited <place> and walked ' and leaves the cursor after the one space", async ({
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
    name: `Left address ${Date.now()}`,
  });
  const opId = op.id ?? op.operationId ?? op;
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Australia/Perth",
  });
  const target = await post("target.create", {
    operationId: opId,
    name: `SANTOS Left ${Date.now()}`,
    firstNames: "Miguel",
    surname: "SANTOS",
  });
  const sheet = await post("sheet.create", {
    operationId: opId,
    targetId: target.id ?? target.targetId ?? target,
    sheetDate: today,
    sheetCins: [{ cin, hasImages: false, isTeamLeader: true, isAuthor: true }],
  });
  const sheetId = sheet.id ?? sheet.sheetId;
  await post("row.create", {
    sheetId,
    observation: "SANTOS entered Almuna and continued out of sight.",
  });
  await page.goto(`/sheet/${sheetId}`);
  await page.getByText("Target Logger", { exact: true }).first().click();

  const left = page.getByRole("button", { name: "Left address", exact: true });
  await expect(left).toBeVisible();
  await left.click();

  // A new row, open for typing, with the sentence stopping after "walked ".
  const box = page.locator("textarea").first();
  await expect(box).toBeVisible();
  await expect(box).toHaveValue("SANTOS exited Almuna and walked ");
  await expect(box).not.toHaveValue(/\[route\]|\[location\]/);
  // The cursor is after that one space, ready to type straight on.
  await expect
    .poll(async () =>
      box.evaluate(
        (el: HTMLTextAreaElement) =>
          el.selectionStart === el.value.length &&
          el.selectionEnd === el.value.length
      )
    )
    .toBe(true);
  await box.pressSequentially("across the road towards Woolworths.");
  await expect(box).toHaveValue(
    "SANTOS exited Almuna and walked across the road towards Woolworths."
  );
});

// A vehicle only written as "parked and unattended ... in the vicinity of <place>"
// after the target went inside that place: the card still offers "Tgt to <rego>"
// and "<rego> Depart" (shared/vehicleEventPatterns.ts matchUnattendedVehicles).
async function unattendedSheet(page: import("@playwright/test").Page) {
  const cin = process.env.E2E_CIN ?? "E2E1";
  await page.goto("/");
  const post = async (path: string, json: unknown) => {
    const r = await page.request.post(`/api/trpc/${path}`, { data: { json } });
    expect(r.ok(), await r.text()).toBeTruthy();
    return (await r.json()).result.data.json;
  };
  const op = await post("operation.create", {
    name: `Unattended ${Date.now()}`,
  });
  const opId = op.id ?? op.operationId ?? op;
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Australia/Perth",
  });
  const target = await post("target.create", {
    operationId: opId,
    name: `SANTOS Unattended ${Date.now()}`,
    firstNames: "Miguel",
    surname: "SANTOS",
  });
  const sheet = await post("sheet.create", {
    operationId: opId,
    targetId: target.id ?? target.targetId ?? target,
    sheetDate: today,
    sheetCins: [{ cin, hasImages: false, isTeamLeader: true, isAuthor: true }],
  });
  const sheetId = sheet.id ?? sheet.sheetId;
  const row = (observation: string) =>
    post("row.create", { sheetId, observation });
  await row(
    "Surveillance commenced in the vicinity of Dental Boutique Perth, 634 Murray Street, WEST PERTH WA (Dental Boutique Perth)."
  );
  await row("SANTOS entered Dental Boutique Perth and continued out of sight.");
  await row(
    "Vehicle 1EMB303 parked and unattended on Murray Street, PERTH, in the vicinity of Dental Boutique Perth."
  );
  await page.goto(`/sheet/${sheetId}`);
  await page.getByText("Target Logger", { exact: true }).first().click();
}

test("a vehicle found parked and unattended near where the target is inside gets Tgt to / Depart", async ({
  page,
}) => {
  await unattendedSheet(page);
  await expect(
    page.getByRole("button", { name: "Tgt to 1EMB303", exact: true })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Left address", exact: true })
  ).toBeVisible();
  const depart = page.getByRole("button", {
    name: "1EMB303 Depart",
    exact: true,
  });
  await expect(depart).toBeVisible();
  // Nobody was seen in it, so a depart pressed straight away says so.
  await depart.click();
  const departed = page
    .locator("tbody tr")
    .filter({ hasText: "departed Dental Boutique Perth" });
  await expect(departed).toHaveCount(1);
  await expect(departed).toContainText(
    "Vehicle 1EMB303, unseen occupant/s, departed Dental Boutique Perth"
  );
});

test("Tgt to an unattended vehicle, then Depart, names him in it", async ({
  page,
}) => {
  await unattendedSheet(page);
  await page
    .getByRole("button", { name: "Tgt to 1EMB303", exact: true })
    .click();
  await expect(
    page
      .locator("tbody tr")
      .filter({ hasText: "walked towards Vehicle 1EMB303" })
  ).toHaveCount(1);
  await page
    .getByRole("button", { name: "1EMB303 Depart", exact: true })
    .click();
  const departed = page
    .locator("tbody tr")
    .filter({ hasText: "departed Dental Boutique Perth" });
  await expect(departed).toHaveCount(1);
  // The one person who got into a vehicle found unattended is its driver and
  // sole occupant (the DSO chip's wording), not a bare "SANTOS".
  await expect(departed).toContainText(
    "Vehicle 1EMB303, SANTOS driver and sole occupant, departed"
  );
  await expect(departed).not.toContainText("unseen occupant");
});

test("At the start: two vehicles parked and unattended where surveillance commenced offer Depart TGT / Depart US", async ({
  page,
}) => {
  const cin = process.env.E2E_CIN ?? "E2E1";
  await page.goto("/");
  const post = async (path: string, json: unknown) => {
    const r = await page.request.post(`/api/trpc/${path}`, { data: { json } });
    expect(r.ok(), await r.text()).toBeTruthy();
    return (await r.json()).result.data.json;
  };
  const op = await post("operation.create", { name: `At start ${Date.now()}` });
  const opId = op.id ?? op.operationId ?? op;
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Australia/Perth",
  });
  const target = await post("target.create", {
    operationId: opId,
    name: `DARYANI Start ${Date.now()}`,
    firstNames: "Arman",
    surname: "DARYANI",
  });
  const sheet = await post("sheet.create", {
    operationId: opId,
    targetId: target.id ?? target.targetId ?? target,
    sheetDate: today,
    sheetCins: [{ cin, hasImages: false, isTeamLeader: true, isAuthor: true }],
  });
  const sheetId = sheet.id ?? sheet.sheetId;
  await post("row.create", {
    sheetId,
    observation:
      "A charcoal Volvo XC60 station sedan, bearing WA registration 1DAR77 (Vehicle 1DAR77) and a white Isuzu D-MAX Utility, bearing WA registration 1ARD64 (Vehicle 1ARD64), park and unattended in the driveway at 4 Lawley Crescent.",
  });
  await post("row.create", {
    sheetId,
    observation:
      "Surveillance commenced in the vicinity of 4 Lawley Crescent, MOUNT LAWLEY WA (4 Lawley Crescent).",
  });
  await page.goto(`/sheet/${sheetId}`);
  await page.getByText("Target Logger", { exact: true }).first().click();

  // Both vehicles, each with the two options.
  for (const rego of ["1DAR77", "1ARD64"]) {
    await expect(
      page.getByRole("button", { name: `${rego} Depart TGT`, exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: `${rego} Depart US`, exact: true })
    ).toBeVisible();
  }

  await page
    .getByRole("button", { name: "1DAR77 Depart TGT", exact: true })
    .click();
  const departed = page
    .locator("tbody tr")
    .filter({ hasText: "departed 4 Lawley Crescent" });
  await expect(departed).toHaveCount(1);
  await expect(departed).toContainText(
    "Vehicle 1DAR77, DARYANI driver and sole occupant, departed 4 Lawley Crescent"
  );
});

test("a target with no logged position, and vehicles parked, can walk away or walk to a vehicle", async ({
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
    name: `Not located ${Date.now()}`,
  });
  const opId = op.id ?? op.operationId ?? op;
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Australia/Perth",
  });
  const target = await post("target.create", {
    operationId: opId,
    name: `CORNELL NotLocated ${Date.now()}`,
    firstNames: "John",
    surname: "CORNELL",
  });
  const sheet = await post("sheet.create", {
    operationId: opId,
    targetId: target.id ?? target.targetId ?? target,
    sheetDate: today,
    sheetCins: [{ cin, hasImages: false, isTeamLeader: true, isAuthor: true }],
  });
  const sheetId = sheet.id ?? sheet.sheetId;
  const row = (observation: string) =>
    post("row.create", { sheetId, observation });
  await row(
    "A black Land Rover Defender 4WD, bearing TAS registration 3DFA45 (Vehicle 3DFA45), park and unattended on Salamanca Place, in the vicinity of MOSS Hotel - 39."
  );
  await row(
    "A green BMW X5, bearing TAS registration R45R45 (Vehicle R45R45), arrived at MOSS Hotel - 39 and parked in the driveway."
  );
  await page.goto(`/sheet/${sheetId}`);
  await page.getByText("Target Logger", { exact: true }).first().click();

  // CORNELL has no position, yet the card lets the officer log what he does.
  await expect(page.getByText("Not located").first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Walked away", exact: true })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Tgt to 3DFA45", exact: true })
  ).toBeVisible();
  const toBmw = page.getByRole("button", {
    name: "Tgt to R45R45",
    exact: true,
  });
  await expect(toBmw).toBeVisible();

  await toBmw.click();
  const logged = page
    .locator("tbody tr")
    .filter({ hasText: "walked towards Vehicle R45R45" });
  await expect(logged).toHaveCount(1);
  await expect(logged).toContainText(
    "CORNELL exited MOSS Hotel - 39 and walked towards Vehicle R45R45."
  );
});

test("'checked into <building>, entered the elevators' keeps them inside the building — one card, no 'the elevators' (even when the rows are read out of order)", async ({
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
    name: `Checked in ${Date.now()}`,
  });
  const opId = op.id ?? op.operationId ?? op;
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Australia/Perth",
  });
  const target = await post("target.create", {
    operationId: opId,
    name: `HADDAD CheckedIn ${Date.now()}`,
    firstNames: "A",
    surname: "HADDAD",
  });
  const sheet = await post("sheet.create", {
    operationId: opId,
    targetId: target.id ?? target.targetId ?? target,
    sheetDate: today,
    sheetCins: [{ cin, hasImages: false, isTeamLeader: true, isAuthor: true }],
  });
  const sheetId = sheet.id ?? sheet.sheetId;
  // The check-in row has a sort time; the arrival row has a time written but
  // none to sort by, so it is read after it — the order that left a second
  // card, "HADDAD and UM1 checked into the Crown Towers Perth · Inside the
  // elevators", beside the real one.
  await post("row.create", {
    sheetId,
    time: "07:31 AM",
    timeMinutes: 451,
    observation:
      "HADDAD and UM1 checked into the Crown Towers Perth, entered the elevators, and continued out of sight.",
  });
  await post("row.create", {
    sheetId,
    time: "07:30 AM",
    observation:
      "Vehicle 1TDM414, HADDAD driver and UM1 front passenger, arrived at Crown Towers Perth, BURSWOOD WA (Crown Towers Perth) and stopped in the valet parking.\n\nHADDAD and UM1 exited the vehicle, entered Crown Towers Perth and continued out of sight.",
  });
  await page.goto(`/sheet/${sheetId}`);
  await page.getByText("Target Logger", { exact: true }).first().click();

  // They are inside the building (on the parked vehicle's card, as in the
  // owner's sheet) — and only there.
  await expect(page.getByText(/inside the address/i).first()).toBeVisible();
  await expect(page.getByText(/Inside the elevators/)).toHaveCount(0);
  // The only "checked into" on the page is the officer's own row.
  await expect(
    page.getByText("checked into the Crown Towers Perth")
  ).toHaveCount(1);
});
