import type { Comment } from "@inline/shared";

/** What narrative order depends on. */
export type Ordered = Pick<Comment, "id" | "seq" | "createdAt">;

/**
 * Narrative order: by seq, with unnumbered comments last. Agents running in
 * parallel can claim the same seq, so fall back to creation time, then id.
 */
export function compareOrder(a: Ordered, b: Ordered): number {
  const sa = a.seq ?? Infinity;
  const sb = b.seq ?? Infinity;
  if (sa !== sb) return sa < sb ? -1 : 1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * The entry one step away from `current` in an already sorted list, or
 * undefined at either end. `current` is compared by position rather than looked
 * up, so stepping still works after it has been dismissed. With no `current`,
 * stepping starts from the matching end of the list.
 */
export function step<T>(
  sorted: readonly T[],
  current: T | undefined,
  direction: 1 | -1,
  compare: (a: T, b: T) => number
): T | undefined {
  const candidates = direction === 1 ? sorted : [...sorted].reverse();
  if (current === undefined) return candidates[0];
  return candidates.find((e) => compare(e, current) * direction > 0);
}
