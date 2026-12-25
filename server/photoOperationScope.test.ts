import { describe, expect, it } from "vitest";
import {
  intersectOperationIds,
  onlyOperations,
} from "@shared/photoOperationScope";

// Perth Airport carries a photo from AURORA (operation 1) and one from
// Tasmania (operation 2); the Tasmania pin must show only its own.
const photos = [
  { id: 1, operationId: 1 },
  { id: 2, operationId: 2 },
  { id: 3, operationId: 2 },
  { id: 4, operationId: null },
];

describe("a map pop-up's photos are the operation's own", () => {
  it("keeps only the operations asked for", () => {
    expect(onlyOperations(photos, [2]).map(p => p.id)).toEqual([2, 3]);
    expect(onlyOperations(photos, [1, 2]).map(p => p.id)).toEqual([1, 2, 3]);
    expect(onlyOperations(photos, [9])).toEqual([]);
    // none selected on the map = no photos, not every photo
    expect(onlyOperations(photos, [])).toEqual([]);
  });

  it("the profile pages ask for nothing and get everything", () => {
    expect(onlyOperations(photos).map(p => p.id)).toEqual([1, 2, 3, 4]);
    expect(onlyOperations(photos, null).map(p => p.id)).toEqual([1, 2, 3, 4]);
  });

  it("a photo with no operation is never one of an operation's own", () => {
    expect(onlyOperations(photos, [1, 2]).some(p => p.id === 4)).toBe(false);
  });

  it("the counts are cut to the operations asked for, within what the person may see", () => {
    // may see 1 and 2 only
    const allowed = new Set([1, 2]);
    expect(Array.from(intersectOperationIds(allowed, [2, 5])!)).toEqual([2]);
    expect(Array.from(intersectOperationIds(allowed)!).sort()).toEqual([1, 2]);
    // may see everything: just the ones asked for
    expect(Array.from(intersectOperationIds(null, [2])!)).toEqual([2]);
    expect(intersectOperationIds(null)).toBeNull();
    // nothing asked for in an empty selection = nothing counted
    expect(intersectOperationIds(allowed, [])!.size).toBe(0);
  });
});
