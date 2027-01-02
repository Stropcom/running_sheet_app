// Sheet fingerprint: once EVERY row on a sheet is certified the running sheet
// PDF prints a fingerprint in its footer, the Sheet history records it as a
// numbered revision, and a changed-then-certified-again sheet gets a new one.
// Before that the footer says the sheet is not fully certified.
//
// Needs a running instance and a real account — see e2e/README.md.
import { test, expect, type Page } from "@playwright/test";
import { USERNAME, PASSWORD, createOperationAndSheet } from "./helpers";

test.skip(
  !USERNAME || !PASSWORD,
  "E2E_USERNAME/E2E_PASSWORD not set — see e2e/README.md"
);

async function call<T = any>(page: Page, path: string, json: unknown) {
  const r = await page.request.post(`/api/trpc/${path}`, { data: { json } });
  const body = await r.json();
  if (!r.ok())
    throw new Error(`${path}: ${JSON.stringify(body.error?.json?.message)}`);
  return body.result.data.json as T;
}

async function get<T = any>(page: Page, path: string, json: unknown) {
  const input = encodeURIComponent(JSON.stringify({ json }));
  const r = await page.request.get(`/api/trpc/${path}?input=${input}`);
  const body = await r.json();
  if (!r.ok())
    throw new Error(`${path}: ${JSON.stringify(body.error?.json?.message)}`);
  return body.result.data.json as T;
}

test("the sheet fingerprint is printed once every row is certified and recorded as revisions", async ({
  page,
}) => {
  const { sheetId } = await createOperationAndSheet(page);
  const me = await call<any>(page, "auth.me", undefined).catch(() => null);
  const cin = (me?.cin as string | undefined) ?? "E2E1";

  const rowIds: number[] = [];
  const memberIds: number[] = [];
  for (const [i, text] of ["First sighting", "Second sighting"].entries()) {
    const r = await call<{ id: number }>(page, "row.create", {
      sheetId,
      autoFill: false,
      time: `0${i + 1}:00 PM`,
      timeMinutes: 780 + i * 60,
      observation: text,
    });
    rowIds.push(r.id);
    memberIds.push(
      (
        await call<{ id: number }>(page, "member.add", {
          rowId: r.id,
          memberName: cin,
        })
      ).id
    );
  }

  // One row certified, one not: no fingerprint yet.
  await call(page, "certification.certify", {
    rowId: rowIds[0],
    memberId: memberIds[0],
  });
  let exp = await get<any>(page, "export.sheetData", { id: sheetId });
  expect(exp.sheetFingerprint).toBeNull();
  let h = await get<any>(page, "rowHistory.bySheet", { sheetId });
  expect(h.fingerprints).toHaveLength(0);
  expect(h.fullyCertified).toBe(false);

  // The last row certified: revision 1.
  await call(page, "certification.certify", {
    rowId: rowIds[1],
    memberId: memberIds[1],
  });
  h = await get<any>(page, "rowHistory.bySheet", { sheetId });
  expect(h.fingerprints).toHaveLength(1);
  const rev1 = h.fingerprints[0];
  expect(rev1).toMatchObject({ revision: 1, rows: 2, actorCIN: cin });
  expect(rev1.fingerprint).toMatch(/^[0-9a-f]{64}$/);
  expect(h.currentFingerprint).toBe(rev1.fingerprint);
  expect(h.chain).toMatchObject({ ok: true });

  // Printing gives the same number and does not add a revision.
  exp = await get<any>(page, "export.sheetData", { id: sheetId });
  expect(exp.sheetFingerprint).toEqual({
    fingerprint: rev1.fingerprint,
    revision: 1,
  });
  h = await get<any>(page, "rowHistory.bySheet", { sheetId });
  expect(h.fingerprints).toHaveLength(1);

  // The PDF footer shows it (and the words a reader looks for).
  await page.goto(`/sheet/${sheetId}`);
  // Export does nothing until the sheet has loaded.
  await expect(page.getByText("Second sighting")).toBeVisible();
  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    page.locator("button:visible", { hasText: "Export" }).first().click(),
  ]);
  await expect(popup.locator(".footer-fp").first()).toContainText(
    "Sheet fingerprint · revision 1"
  );
  // The whole number is on one line under the label.
  await expect(popup.locator(".footer-fp-number")).toHaveCount(1);
  const printed = (
    await popup.locator(".footer-fp-number").first().innerText()
  ).replace(/\s/g, "");
  expect(printed).toBe(rev1.fingerprint);
  await popup.close();

  // Unlock a row and change it: the sheet is open again, footer says so.
  await call(page, "certification.uncertifyAll", { rowId: rowIds[0] });
  await call(page, "row.update", {
    id: rowIds[0],
    observation: "First sighting, corrected",
  });
  exp = await get<any>(page, "export.sheetData", { id: sheetId });
  expect(exp.sheetFingerprint).toBeNull();

  // Certified again: revision 2, a different number.
  await call(page, "certification.certify", {
    rowId: rowIds[0],
    memberId: memberIds[0],
  });
  h = await get<any>(page, "rowHistory.bySheet", { sheetId });
  expect(h.fingerprints.map((f: any) => f.revision)).toEqual([1, 2]);
  const rev2 = h.fingerprints[1];
  expect(rev2.fingerprint).not.toBe(rev1.fingerprint);
  expect(h.currentFingerprint).toBe(rev2.fingerprint);
  exp = await get<any>(page, "export.sheetData", { id: sheetId });
  expect(exp.sheetFingerprint).toEqual({
    fingerprint: rev2.fingerprint,
    revision: 2,
  });

  // The Sheet history page lists both and checks a number from a printout.
  await page.goto(`/sheet-history/${sheetId}`);
  const report = page.locator(".sh");
  await expect(report.getByText("Revision 1", { exact: true })).toBeVisible();
  await expect(report.getByText("Revision 2", { exact: true })).toBeVisible();
  await expect(report.getByText(rev2.fingerprint)).toBeVisible();
  await expect(report.getByText("History intact.")).toBeVisible();

  const box = page.getByLabel("Check a printed running sheet");
  await box.fill(
    rev1.fingerprint.slice(0, 8) + " " + rev1.fingerprint.slice(8)
  );
  await expect(page.getByText(/Matches revision 1/)).toBeVisible();
  await expect(page.getByText(/an earlier version/)).toBeVisible();
  await box.fill(rev2.fingerprint);
  await expect(
    page.getByText(/Matches revision 2.*as it stands now/)
  ).toBeVisible();
  await box.fill("0".repeat(64));
  await expect(page.getByText(/Not found/)).toBeVisible();
});
