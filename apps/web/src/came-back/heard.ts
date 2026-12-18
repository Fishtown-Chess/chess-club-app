// "How did you hear about us?": asked once, on a new account's first visit to the profile,
// and optional. The brand guide's weekly sheet asked it at the door. The answer is kept apart from
// the profile, where every member could read it: only organizers and admins read the answers, on
// the came-back board (table how_they_heard).

/** The answers, as the database names them. */
export type HeardSource = "instagram" | "reddit" | "friend" | "walked_by" | "other";

/** In the order the question offers them, with the words it uses. */
export const HEARD_SOURCES: readonly { value: HeardSource; label: string; inLine: string }[] = [
  { value: "instagram", label: "Instagram", inLine: "Instagram" },
  { value: "reddit", label: "Reddit", inLine: "Reddit" },
  { value: "friend", label: "A friend", inLine: "a friend" },
  { value: "walked_by", label: "Walked by", inLine: "walked by" },
  { value: "other", label: "Somewhere else", inLine: "somewhere else" },
];

/** How many of a night's first-timers gave each answer. */
export type HeardCounts = Record<HeardSource, number>;

export const NO_ANSWERS: HeardCounts = { instagram: 0, reddit: 0, friend: 0, walked_by: 0, other: 0 };

/** The counts of several nights added together. */
export function addHeard(all: readonly HeardCounts[]): HeardCounts {
  const sum = { ...NO_ANSWERS };
  for (const counts of all) for (const { value } of HEARD_SOURCES) sum[value] += counts[value];
  return sum;
}

/**
 * "How they heard: Instagram 2, a friend 1. 1 didn't say." for `newPlayers` first-timers. Only the
 * answers someone gave are listed, most first; null when nobody was new.
 */
export function heardLine(counts: HeardCounts, newPlayers: number): string | null {
  if (newPlayers === 0) return null;
  const given = HEARD_SOURCES.map(({ value, inLine }) => ({ inLine, count: counts[value] }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count);
  const said = given.reduce((total, { count }) => total + count, 0);
  const silent = newPlayers - said;
  if (said === 0) return newPlayers === 1 ? "How they heard: they didn't say." : "How they heard: none of them said.";
  const list = given.map(({ inLine, count }) => `${inLine} ${count}`).join(", ");
  return `How they heard: ${list}.${silent > 0 ? ` ${silent} didn't say.` : ""}`;
}
