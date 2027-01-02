// Row history: after a row has been fully certified, everything done to it is
// kept in the background — nothing extra for the officer. Drives the real
// server end to end: certify, unlock, edit, photo in, re-certify, photo out,
// delete — then reads the history back and checks every step is on the record,
// the chain is intact and before-certification edits left nothing behind.
//
// Needs a running instance and a real account — see e2e/README.md.
import { createHash } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import {
  USERNAME,
  PASSWORD,
  createOperationAndSheet,
  makePng,
} from "./helpers";

test.skip(
  !USERNAME || !PASSWORD,
  "E2E_USERNAME/E2E_PASSWORD not set — see e2e/README.md"
);

async function call<T = any>(page: Page, path: string, json: unknown) {
  const r = await page.request.post(`/api/trpc/${path}`, { data: { json } });
  const body = await r.json();
  if (!r.ok()) {
    throw new Error(`${path}: ${JSON.stringify(body.error?.json?.message)}`);
  }
  return body.result.data.json as T;
}

async function callExpectingError(page: Page, path: string, json: unknown) {
  const r = await page.request.post(`/api/trpc/${path}`, { data: { json } });
  expect(r.ok()).toBe(false);
  return (await r.json()).error.json.message as string;
}

async function history(page: Page, sheetId: number) {
  const input = encodeURIComponent(JSON.stringify({ json: { sheetId } }));
  const r = await page.request.get(
    `/api/trpc/rowHistory.bySheet?input=${input}`
  );
  expect(r.ok()).toBe(true);
  return (await r.json()).result.data.json;
}

test("everything done to a row after it is certified is recorded", async ({
  page,
}) => {
  const { sheetId } = await createOperationAndSheet(page);

  // A row, with this officer's CIN on it.
  const created = await call<{ id: number }>(page, "row.create", {
    sheetId,
    autoFill: false,
    time: "01:51 PM",
    timeMinutes: 831,
    observation: "Target seen leaving the address",
  });
  const rowId = created.id;
  const me = await call<any>(page, "auth.me", undefined).catch(() => null);
  const cin = (me?.cin as string | undefined) ?? "E2E1";
  const added = await call<{ id: number }>(page, "member.add", {
    rowId,
    memberName: cin,
  });

  // Before certification, editing is free and leaves nothing behind.
  await call(page, "row.update", {
    id: rowId,
    observation: "Target seen leaving the address on foot",
  });
  expect((await history(page, sheetId)).entries).toHaveLength(0);

  // First full certification seals the row.
  await call(page, "certification.certify", { rowId, memberId: added.id });
  let h = await history(page, sheetId);
  expect(h.entries.map((e: any) => e.kind)).toEqual(["sealed"]);
  expect(h.entries[0].after.observation).toBe(
    "Target seen leaving the address on foot"
  );
  expect(h.entries[0].after.signatures).toHaveLength(1);

  // A locked row can't be edited.
  expect(
    await callExpectingError(page, "row.update", {
      id: rowId,
      observation: "sneaky",
    })
  ).toMatch(/locked/i);

  // Unlock (no reason asked), then change it.
  await call(page, "certification.uncertifyAll", { rowId });
  await call(page, "row.update", {
    id: rowId,
    observation: "Target seen leaving the address in a white vehicle",
  });
  // Saving the same text again is not a change.
  await call(page, "row.update", {
    id: rowId,
    observation: "Target seen leaving the address in a white vehicle",
  });

  // A photo added after certification.
  const png = makePng(96);
  const up = await page.request.post(
    `/api/attachments/upload-raw?rowId=${rowId}&fileName=a.png&mimeType=image/png`,
    { data: png, headers: { "Content-Type": "image/png" } }
  );
  expect(up.ok()).toBe(true);
  const photo = (await up.json()) as { id: number; url: string };

  // Certify again.
  await call(page, "certification.certify", { rowId, memberId: added.id });

  h = await history(page, sheetId);
  expect(h.entries.map((e: any) => e.kind)).toEqual([
    "sealed",
    "unlocked",
    "amended",
    "photo_added",
    "recertified",
  ]);
  const amended = h.entries[2];
  expect(amended.before.observation).toBe(
    "Target seen leaving the address on foot"
  );
  expect(amended.after.observation).toBe(
    "Target seen leaving the address in a white vehicle"
  );
  expect(amended.actorCIN).toBe(cin);

  // The photo's fingerprint is the SHA-256 of the stored file.
  const added1 = h.entries[3].after.photos[0];
  const bytes = Buffer.from(await (await page.request.get(photo.url)).body());
  expect(added1.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));

  // Take the photo off and delete the row — both after certification.
  await call(page, "certification.uncertifyAll", { rowId });
  await call(page, "attachment.delete", { id: photo.id });
  await call(page, "row.delete", { id: rowId });

  h = await history(page, sheetId);
  expect(h.entries.map((e: any) => e.kind)).toEqual([
    "sealed",
    "unlocked",
    "amended",
    "photo_added",
    "recertified",
    "unlocked",
    "photo_withdrawn",
    "deleted",
  ]);
  const withdrawn = h.entries[6];
  expect(withdrawn.before.photos).toHaveLength(1);
  expect(withdrawn.after.photos).toHaveLength(0);
  expect(withdrawn.before.photos[0].sha256).toBe(added1.sha256);
  // The deleted row is kept in full, with its photo's record already gone
  // (withdrawn earlier) and its last text.
  const deleted = h.entries[7];
  expect(deleted.before.observation).toBe(
    "Target seen leaving the address in a white vehicle"
  );
  expect(deleted.after).toBeNull();
  // The row is gone from the sheet but its history is not.
  expect(h.certifiedRows).toHaveLength(0);

  // Every entry is chained to the one before; nothing has been altered.
  // (8 row entries + the sheet fingerprint recorded when the row was
  // certified and again when it was certified again.)
  expect(h.chain).toMatchObject({ ok: true, count: 10 });
  expect(h.fingerprints).toHaveLength(2);
  expect(h.fingerprints[1].fingerprint).not.toBe(h.fingerprints[0].fingerprint);
  // The row is gone, so the sheet is no longer fully certified.
  expect(h.currentFingerprint).toBeNull();

  // The Sheet history page shows it all, as its own document.
  await page.goto(`/sheet-history/${sheetId}`);
  const report = page.locator(".sh");
  await expect(report.getByText("History intact.")).toBeVisible();
  await expect(
    report.getByText("Certified (all CINs signed)", { exact: true })
  ).toBeVisible();
  await expect(
    report.getByText("Unlocked for editing", { exact: true }).first()
  ).toBeVisible();
  await expect(
    report.getByText("Changed after certification", { exact: true }).first()
  ).toBeVisible();
  await expect(
    report.getByText("Photo withdrawn", { exact: true })
  ).toBeVisible();
  await expect(report.getByText("Row deleted", { exact: true })).toBeVisible();
  // The edit shows what was taken out and what was put in.
  await expect(report.locator("del", { hasText: "on foot" })).toBeVisible();
  await expect(
    report.locator("ins", { hasText: "in a white vehicle" })
  ).toBeVisible();
  // The photo's fingerprint is printed.
  await expect(report.getByText(added1.sha256).first()).toBeVisible();

  // Print / PDF opens the same document in its own window.
  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("button", { name: /Print/ }).click(),
  ]);
  await expect(popup.getByText("History intact.")).toBeVisible();
  await expect(popup.getByText("Row deleted", { exact: true })).toBeVisible();
  await expect(popup.getByText("Close Preview")).toBeVisible();
  await popup.close();

  // Phone width: nothing runs off the side.
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`/sheet-history/${sheetId}`);
  await expect(page.locator(".sh").getByText("History intact.")).toBeVisible();
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
