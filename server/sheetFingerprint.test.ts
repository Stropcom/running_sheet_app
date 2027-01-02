import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import type { RowSnapshot } from "../shared/rowHistory";
import {
  fingerprintInput,
  fingerprintLines,
  isFullyCertified,
  matchTypedFingerprint,
  normaliseTypedFingerprint,
} from "../shared/sheetFingerprint";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

function row(over: Partial<RowSnapshot> = {}): RowSnapshot {
  return {
    rowId: 1,
    sheetId: 9,
    rowNumber: 1,
    time: "01:51 PM",
    timeMinutes: 831,
    rowDate: "2027-01-02",
    observation: "Target seen leaving the address",
    members: ["484"],
    signatures: [{ cin: "484", by: "484", at: 1000 }],
    photos: [],
    locked: true,
    ...over,
  };
}

describe("sheet fingerprint", () => {
  it("is the same for the same certified content", () => {
    expect(sha(fingerprintInput([row()]))).toBe(sha(fingerprintInput([row()])));
  });

  it("does not depend on the order the rows are listed in", () => {
    const a = row({ rowId: 1 });
    const b = row({ rowId: 2, observation: "Second" });
    expect(fingerprintInput([a, b])).toBe(fingerprintInput([b, a]));
  });

  it("changes when the text, time, people, a signature or a photo changes", () => {
    const base = sha(fingerprintInput([row()]));
    const changed = [
      row({ observation: "Target seen leaving the address." }),
      row({ time: "01:52 PM" }),
      row({ rowDate: "2027-01-03" }),
      row({ members: ["484", "503"] }),
      row({ signatures: [{ cin: "484", by: "484", at: 2000 }] }),
      row({
        photos: [
          {
            id: 1,
            key: "k",
            url: "u",
            mimeType: "image/png",
            sha256: "ab",
            caption: null,
            uploadedByCIN: null,
            uploadedAt: 1,
          },
        ],
      }),
    ];
    for (const r of changed) expect(sha(fingerprintInput([r]))).not.toBe(base);
  });

  it("changes when a row is added or removed", () => {
    expect(fingerprintInput([row()])).not.toBe(
      fingerprintInput([row(), row({ rowId: 2 })])
    );
  });

  it("ignores things that are not evidence (row number, locked flag, url)", () => {
    expect(fingerprintInput([row({ rowNumber: 7, locked: false })])).toBe(
      fingerprintInput([row()])
    );
  });
});

describe("isFullyCertified", () => {
  it("needs rows, and every one locked", () => {
    expect(isFullyCertified([])).toBe(false);
    expect(isFullyCertified([{ isLocked: true }, { isLocked: false }])).toBe(
      false
    );
    expect(isFullyCertified([{ isLocked: true }, { isLocked: true }])).toBe(
      true
    );
  });
});

describe("printing and checking a fingerprint", () => {
  const fp = sha("x");
  it("splits 64 characters into two printed lines of 32", () => {
    const lines = fingerprintLines(fp);
    expect(lines).toHaveLength(2);
    expect(lines.join(" ").replace(/ /g, "")).toBe(fp);
    expect(lines[0]).toMatch(
      /^[0-9a-f]{8} [0-9a-f]{8} [0-9a-f]{8} [0-9a-f]{8}$/
    );
  });

  it("reads a number typed from a printout, spaces and capitals included", () => {
    const typed = fingerprintLines(fp).join("  ").toUpperCase();
    expect(normaliseTypedFingerprint(typed)).toBe(fp);
  });

  it("matches a revision by the whole number or its first 12 characters", () => {
    const revs = [
      { revision: 1, fingerprint: sha("a") },
      { revision: 2, fingerprint: fp },
    ];
    expect(matchTypedFingerprint(fp, revs)?.revision).toBe(2);
    expect(matchTypedFingerprint(fp.slice(0, 12), revs)?.revision).toBe(2);
    expect(matchTypedFingerprint(fp.slice(0, 11), revs)).toBeNull();
    expect(matchTypedFingerprint(sha("other"), revs)).toBeNull();
  });
});
