/**
 * Starting quad from an external rating.
 *
 * Lifted from `tierFor()` and `onEdge()` in the first prototype of the Ladder.
 */
import type { PlayerId } from "../types.ts";

/** Quad numbers 1 (strongest) to 4. */
export type Tier = 1 | 2 | 3 | 4;

/**
 * The quad a rating starts in: 1500 and up is Quad 1, 1000 to 1499 Quad 2,
 * 500 to 999 Quad 3, everything else (including no rating) Quad 4.
 */
export function tierFor(rating: number | null | undefined): Tier {
  if (rating == null || Number.isNaN(rating)) return 4;
  if (rating >= 1500) return 1;
  if (rating >= 1000) return 2;
  if (rating >= 500) return 3;
  return 4;
}

/** True when the rating sits exactly on a band line (500, 1000 or 1500). */
export function onEdge(rating: number | null | undefined): boolean {
  return rating === 500 || rating === 1000 || rating === 1500;
}

/**
 * The quads a player may choose from. Normally one; on a band line, the two
 * quads either side of it, higher quad first.
 */
export function tierOptions(rating: number | null | undefined): Tier[] {
  const t = tierFor(rating);
  return onEdge(rating) ? [t, (t + 1) as Tier] : [t];
}

/**
 * Insert a new player into the ladder by starting tier: after every player
 * whose starting tier is the same or higher, before the first with a lower one.
 * `tierOf` maps existing ladder players to their starting tier (missing means 4).
 * Returns a new array.
 */
export function insertByTier(
  ladder: readonly PlayerId[],
  tierOf: Readonly<Record<PlayerId, Tier | undefined>>,
  id: PlayerId,
  tier: Tier,
): PlayerId[] {
  const out = ladder.slice();
  let i = 0;
  while (i < out.length && (tierOf[out[i]!] ?? 4) <= tier) i++;
  out.splice(i, 0, id);
  return out;
}
