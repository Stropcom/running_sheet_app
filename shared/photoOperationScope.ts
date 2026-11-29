// Photos on a map pop-up belong to the operation(s) the map is showing.
//
// A location's photos are linked by its address, so the same airport carries
// photos from every operation that was ever there. The location PROFILE shows
// all of them (it is the whole picture of that place); a map pop-up is about
// the operation on screen and must show only that operation's own photos — an
// AURORA photo at Perth Airport has no place on the Tasmania operation's pin.
// `requested` is the operations the screen is about; left out, nothing is
// narrowed (the profile pages, which ask for everything).

/** What a counts query may read: the operations the person may see, cut down to
 * the ones asked for. `null` = no limit at all. */
export function intersectOperationIds(
  allowed: ReadonlySet<number> | null,
  requested?: readonly number[] | null
): Set<number> | null {
  if (!requested) return allowed ? new Set(allowed) : null;
  const wanted = new Set(requested);
  if (!allowed) return wanted;
  return new Set(Array.from(wanted).filter(id => allowed.has(id)));
}

/** The rows on the operations asked for (every row when none were asked for).
 * A photo with no operation is never one of "its own". */
export function onlyOperations<T extends { operationId?: number | null }>(
  rows: readonly T[],
  requested?: readonly number[] | null
): T[] {
  if (!requested) return [...rows];
  const wanted = new Set(requested);
  return rows.filter(r => r.operationId != null && wanted.has(r.operationId));
}
