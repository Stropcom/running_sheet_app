import { describe, expect, it } from "vitest";
import { describeChanges, imageryEntriesText } from "@shared/auditChanges";

const labels = { notes: "Notes", sentToIO: "Sent to IO", dueDate: "Due date" };

describe("describeChanges", () => {
  it("says what a field was and what it became", () => {
    expect(describeChanges(labels, { notes: "old" }, { notes: "new" })).toEqual(
      ['Notes: "old" → "new"']
    );
  });

  it("shows an empty value as (empty)", () => {
    expect(describeChanges(labels, { notes: null }, { notes: "x" })).toEqual([
      'Notes: (empty) → "x"',
    ]);
    expect(describeChanges(labels, { notes: "x" }, { notes: null })).toEqual([
      'Notes: "x" → (empty)',
    ]);
  });

  it("says nothing for a field the save leaves as it was", () => {
    expect(describeChanges(labels, { notes: "a" }, { notes: "a" })).toEqual([]);
    expect(describeChanges(labels, { notes: null }, { notes: "" })).toEqual([]);
  });

  it("ignores a field the save does not send", () => {
    expect(describeChanges(labels, { notes: "a" }, {})).toEqual([]);
  });

  it("writes ticks as yes / no", () => {
    expect(
      describeChanges(labels, { sentToIO: false }, { sentToIO: true })
    ).toEqual(['Sent to IO: "no" → "yes"']);
  });

  it("can format a field (a date stored as milliseconds)", () => {
    const day = (v: unknown) =>
      v == null ? "" : new Date(Number(v)).toISOString().slice(0, 10);
    expect(
      describeChanges(
        labels,
        { dueDate: Date.UTC(2027, 0, 5) },
        { dueDate: Date.UTC(2027, 0, 9) },
        { dueDate: day }
      )
    ).toEqual(['Due date: "2027-01-05" → "2027-01-09"']);
  });

  it("lists several changes in the order of the labels", () => {
    expect(
      describeChanges(
        labels,
        { notes: "a", sentToIO: false },
        { notes: "b", sentToIO: true }
      )
    ).toEqual(['Notes: "a" → "b"', 'Sent to IO: "no" → "yes"']);
  });
});

describe("imageryEntriesText", () => {
  it("reads stored JSON and sent arrays the same way, without the server's stamps", () => {
    const sent = [
      { cin: "652", rowTime: "01:51 PM", type: "photo", saved: true },
    ];
    const stored = JSON.stringify([
      { ...sent[0], savedByCIN: "652", savedByName: "Strop" },
    ]);
    expect(imageryEntriesText(sent)).toBe(imageryEntriesText(stored));
    expect(imageryEntriesText(sent)).toBe("652 01:51 PM photo saved");
  });
  it("is empty for nothing", () => {
    expect(imageryEntriesText(null)).toBe("");
    expect(imageryEntriesText("[]")).toBe("");
  });
});
