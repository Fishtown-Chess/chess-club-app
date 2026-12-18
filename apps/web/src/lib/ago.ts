// How long ago, in words, for the "Updated 40 seconds ago" line (Updated.tsx).

/**
 * How young "just now" is for a screen that is keeping up. It looks every twenty seconds, so what
 * it shows is never older than one look and the time that look took to answer: under a look and a
 * half is "just now", and the line only starts counting once a look has been missed.
 */
export const JUST_NOW_MS = 30_000;

/**
 * "just now", "40 seconds ago", "3 minutes ago", "2 hours ago". Under a minute it counts in tens
 * of seconds, which is as often as the screen is drawn again.
 *
 * `justNowUnder` is how young "just now" is. A screen whose last look failed passes less, so it
 * does not say "Updated just now" beside "this may be out of date" a look later. It is never
 * less than ten seconds, the smallest amount the line counts in.
 */
export function ago(ms: number, justNowUnder = JUST_NOW_MS): string {
  if (ms < Math.max(justNowUnder, 10_000)) return "just now";
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${Math.floor(seconds / 10) * 10} seconds ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
}
