import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  chainInput,
  contentChanged,
  diffSnapshots,
  memberLabel,
  verifyChain,
  wordDiff,
  type ChainableEntry,
  type RowSnapshot,
  type StoredEntry,
} from "@shared/rowHistory";

const sha = (t: string) => createHash("sha256").update(t).digest("hex");

function snap(over: Partial<RowSnapshot> = {}): RowSnapshot {
  return {
    rowId: 7,
    sheetId: 1,
    rowNumber: 3,
    time: "01:51 PM",
    timeMinutes: 831,
    rowDate: "2026-12-30",
    observation: "Target walked to the vehicle.",
    members: ["652", "459"],
    signatures: [
      { cin: "652", by: "652", at: 1000 },
      { cin: "459", by: "459", at: 2000 },
    ],
    photos: [],
    locked: true,
    ...over,
  };
}

describe("diffSnapshots", () => {
  it("is empty when nothing printed on the row changed", () => {
    expect(diffSnapshots(snap(), snap())).toEqual([]);
  });

  it("reports a changed observation, with the old and the new text", () => {
    const changes = diffSnapshots(
      snap(),
      snap({ observation: "Target walked to the white Lexus." })
    );
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      field: "observation",
      before: "Target walked to the vehicle.",
      after: "Target walked to the white Lexus.",
    });
  });

  it("reports time and date changes", () => {
    const fields = diffSnapshots(
      snap(),
      snap({ time: "02:10 PM", rowDate: "2026-12-31" })
    ).map(c => c.field);
    expect(fields).toEqual(["time", "date"]);
  });

  it("reports people added or removed and shows a spacer as a space", () => {
    const [c] = diffSnapshots(snap(), snap({ members: ["652", "__SPACE__"] }));
    expect(c.field).toBe("members");
    expect(c.before).toBe("652, 459");
    expect(c.after).toBe("652, (space)");
    expect(memberLabel("__SPACE__")).toBe("(space)");
  });

  it("reports a signature taken off", () => {
    const [c] = diffSnapshots(
      snap(),
      snap({ signatures: [{ cin: "652", by: "652", at: 1000 }] })
    );
    expect(c.field).toBe("signatures");
    expect(c.after).toBe("652");
  });

  it("names who signed when they signed for someone else", () => {
    const [c] = diffSnapshots(
      snap({ signatures: [] }),
      snap({ signatures: [{ cin: "459", by: "652", at: 1 }] })
    );
    expect(c.after).toBe("459 (by 652)");
  });

  it("reports a photo added, with its fingerprint", () => {
    const photo = {
      id: 12,
      key: "k",
      url: "/local-uploads/k",
      mimeType: "image/jpeg",
      sha256: "abcdef0123456789",
      caption: null,
      uploadedByCIN: "652",
      uploadedAt: 5,
    };
    const [c] = diffSnapshots(snap(), snap({ photos: [photo] }));
    expect(c.field).toBe("photos");
    expect(c.before).toBe("—");
    expect(c.after).toBe("Photo 12 [abcdef012345]");
  });

  it("has no differences when either side is missing (certified / deleted entries)", () => {
    expect(diffSnapshots(null, snap())).toEqual([]);
    expect(diffSnapshots(snap(), null)).toEqual([]);
  });
});

describe("contentChanged", () => {
  it("ignores signatures and photos — they are recorded by their own steps", () => {
    expect(contentChanged(snap(), snap({ signatures: [] }))).toBe(false);
    expect(contentChanged(snap(), snap({ observation: "x" }))).toBe(true);
    expect(contentChanged(snap(), snap({ members: ["652"] }))).toBe(true);
  });
});

describe("wordDiff", () => {
  const text = (pieces: ReturnType<typeof wordDiff>, kind: string) =>
    pieces
      .filter(p => p.kind === kind)
      .map(p => p.text)
      .join("|");

  it("returns the text unchanged when it did not change", () => {
    expect(wordDiff("same words", "same words")).toEqual([
      { kind: "same", text: "same words" },
    ]);
  });

  it("marks what was taken out and what was put in", () => {
    const d = wordDiff(
      "Target walked to the vehicle.",
      "Target walked to the white Lexus."
    );
    expect(text(d, "removed")).toContain("vehicle.");
    expect(text(d, "added")).toContain("white Lexus.");
    expect(text(d, "same")).toContain("Target walked to the");
    // Putting the pieces back together gives the new text / the old text.
    expect(
      d
        .filter(p => p.kind !== "removed")
        .map(p => p.text)
        .join("")
    ).toBe("Target walked to the white Lexus.");
    expect(
      d
        .filter(p => p.kind !== "added")
        .map(p => p.text)
        .join("")
    ).toBe("Target walked to the vehicle.");
  });

  it("shows a replaced phrase as one removed block and one added block", () => {
    const d = wordDiff(
      "seen leaving the address on foot",
      "seen leaving the address in a white vehicle"
    );
    expect(d.filter(p => p.kind === "removed")).toEqual([
      { kind: "removed", text: "on foot" },
    ]);
    expect(d.filter(p => p.kind === "added")).toEqual([
      { kind: "added", text: "in a white vehicle" },
    ]);
  });

  it("handles an empty old or new text", () => {
    expect(wordDiff("", "new")).toEqual([{ kind: "added", text: "new" }]);
    expect(wordDiff("old", "")).toEqual([{ kind: "removed", text: "old" }]);
  });
});

describe("chain", () => {
  function build(n: number): StoredEntry[] {
    const out: StoredEntry[] = [];
    let prev: string | null = null;
    for (let i = 1; i <= n; i++) {
      const e: ChainableEntry = {
        sheetId: 1,
        rowId: 7,
        kind: i === 1 ? "sealed" : "amended",
        actorUserId: 5,
        actorCIN: "652",
        createdAt: 1000 * i,
        beforeJson: i === 1 ? null : JSON.stringify(snap()),
        afterJson: JSON.stringify(snap({ observation: `v${i}` })),
        note: null,
      };
      const hash = sha(chainInput(prev, e));
      out.push({ ...e, id: i, prevHash: prev, hash });
      prev = hash;
    }
    return out;
  }

  it("accepts an untouched chain and reports its head", () => {
    const entries = build(4);
    const r = verifyChain(entries, sha);
    expect(r).toMatchObject({ ok: true, count: 4, brokenAtId: null });
    expect(r.head).toBe(entries[3].hash);
  });

  it("accepts an empty chain", () => {
    expect(verifyChain([], sha)).toMatchObject({
      ok: true,
      count: 0,
      head: null,
    });
  });

  it("catches a changed entry — text rewritten afterwards", () => {
    const entries = build(4);
    entries[1] = {
      ...entries[1],
      afterJson: JSON.stringify(snap({ observation: "rewritten later" })),
    };
    const r = verifyChain(entries, sha);
    expect(r.ok).toBe(false);
    expect(r.brokenAtId).toBe(2);
  });

  it("catches a changed time or author", () => {
    const a = build(3);
    a[0] = { ...a[0], createdAt: a[0].createdAt + 1 };
    expect(verifyChain(a, sha).brokenAtId).toBe(1);
    const b = build(3);
    b[2] = { ...b[2], actorCIN: "999" };
    expect(verifyChain(b, sha).brokenAtId).toBe(3);
  });

  it("catches an entry removed from the middle", () => {
    const entries = build(4);
    entries.splice(1, 1);
    const r = verifyChain(entries, sha);
    expect(r.ok).toBe(false);
    expect(r.brokenAtId).toBe(3);
  });

  it("catches an entry removed from the start", () => {
    const entries = build(3).slice(1);
    const r = verifyChain(entries, sha);
    expect(r.ok).toBe(false);
    expect(r.brokenAtId).toBe(2);
  });

  it("does not depend on the order the entries arrive in", () => {
    expect(verifyChain([...build(4)].reverse(), sha).ok).toBe(true);
  });
});
