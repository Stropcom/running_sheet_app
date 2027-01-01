// The audit log keeps what was there before and what it became — for Governance
// sign-offs, the Summary (once it has been completed and reopened) and the
// hand-added New Intelligence lines. Writing the Summary the first time is free.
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

async function details(page: Page, sheetId: number): Promise<string[]> {
  const input = encodeURIComponent(JSON.stringify({ json: { sheetId } }));
  const r = await page.request.get(`/api/trpc/auditLog.bySheet?input=${input}`);
  const rows = (await r.json()).result.data.json as {
    details: string | null;
  }[];
  return rows.map(x => x.details ?? "");
}

test("Governance, Summary and Intelligence-line changes are recorded with before and after", async ({
  page,
}) => {
  const { sheetId } = await createOperationAndSheet(page);

  // Governance: a tick and a note.
  await call(page, "governance.update", {
    sheetId,
    sentToIO: true,
    toggledField: "sentToIO",
    toggledValue: true,
  });
  await call(page, "governance.update", { sheetId, notes: "First note" });
  await call(page, "governance.update", { sheetId, notes: "Second note" });
  let log = await details(page, sheetId);
  expect(log).toContain('Governance — Sent to IO: "no" → "yes"');
  expect(log).toContain('Governance — Notes: (empty) → "First note"');
  expect(log).toContain('Governance — Notes: "First note" → "Second note"');
  // Saving what is already there adds nothing.
  const before = log.length;
  await call(page, "governance.update", { sheetId, notes: "Second note" });
  expect((await details(page, sheetId)).length).toBe(before);

  // Summary: writing it the first time leaves no trail of edits...
  await call(page, "summary.getBySheet", { sheetId }).catch(() => null);
  await call(page, "summary.update", {
    sheetId,
    objectives: '["Locate the target"]',
  });
  log = await details(page, sheetId);
  expect(log.some(d => d.startsWith("Summary (after it was completed)"))).toBe(
    false
  );

  // ...but once it has been completed and reopened, changes are recorded.
  await call(page, "summary.complete", { sheetId });
  await call(page, "summary.reopen", { sheetId });
  await call(page, "summary.update", {
    sheetId,
    objectives: '["Locate and follow the target"]',
  });
  log = await details(page, sheetId);
  expect(
    log.some(
      d =>
        d.startsWith("Summary (after it was completed) — Objectives:") &&
        d.includes("Locate the target") &&
        d.includes("Locate and follow the target")
    )
  ).toBe(true);

  // Hand-added New Intelligence lines: the wording is kept on add, edit and removal.
  const line = await call<{ id: number }>(page, "summary.addIntelLine", {
    sheetId,
    category: "items",
    heading: "Bag",
    text: "Carried a blue bag",
  });
  await call(page, "summary.updateIntelLine", {
    sheetId,
    id: line.id,
    category: "items",
    heading: "Bag",
    text: "Carried a red bag",
  });
  await call(page, "summary.removeIntelLine", { sheetId, id: line.id });
  log = await details(page, sheetId);
  expect(
    log.some(d => d.includes("added") && d.includes("Carried a blue bag"))
  ).toBe(true);
  expect(
    log.some(
      d =>
        d.includes("edited") &&
        d.includes('"Carried a blue bag" → "Carried a red bag"')
    )
  ).toBe(true);
  expect(
    log.some(d => d.includes("removed") && d.includes("Carried a red bag"))
  ).toBe(true);
});
