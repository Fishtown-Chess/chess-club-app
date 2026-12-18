// What the check-in list asks for beside the night itself: who is on their first night, who
// a ban keeps out, and how many members haven't said whether they're coming. Each is
// asked on its own, and the list never waits for one.
import { useMemo } from "react";
import type { Tonight } from "../../events/events";
import { useAnswer } from "../../lib/useAnswer";
import type { OrganizerNight, OrganizerStore } from "../../organize/organize";

const NOBODY: ReadonlySet<string> = new Set();

/**
 * Who is on their first night tonight, by the came-back board's rules, for whoever is
 * greeting. Asked again whenever the room changes, since a check-in can make tonight someone's
 * first. Empty until it answers, or when it cannot: then nobody is marked, and nothing else waits.
 */
export function useFirstNights(organize: OrganizerStore, night: OrganizerNight, came: readonly string[]): ReadonlySet<string> {
  const key = [...came].sort().join(",");
  const ask = useMemo(
    () => (organize.firstNights && key !== "" ? () => organize.firstNights!({ id: night.id, startsAt: night.startsAt }) : null),
    [organize, night.id, night.startsAt, key],
  );
  return useAnswer(ask, NOBODY, "Could not find who is on their first meetup");
}

/**
 * Which of the people on the list a ban keeps out, for a quiet mark beside their name and no
 * button to check them in, which the database would refuse. A ban takes their sign-ups and an open
 * night's check-in away when it starts, so this is nearly always nobody. Empty until it answers.
 */
export function useBanned(organize: OrganizerStore, ids: readonly string[]): ReadonlySet<string> {
  const key = [...new Set(ids)].sort().join(",");
  const ask = useMemo(() => (organize.bannedAmong && key !== "" ? () => organize.bannedAmong!(key.split(",")) : null), [organize, key]);
  return useAnswer(ask, NOBODY, "Could not find who is banned");
}

/**
 * How many members haven't said whether they're coming: asked while `asking`, before the
 * night (open, no round paired), and again each time the page has looked at the night (`seen`, the
 * details it read), since a sign-up or a "can't make it" on another phone changes it, and a "can't
 * make it" from someone who never said changes no list here. Null until it answers, or when it
 * cannot: then nothing is said.
 */
export function useUnanswered(organize: OrganizerStore, nightId: string, asking: boolean, seen: Tonight): number | null {
  const ask = useMemo(() => (organize.unanswered && asking ? () => organize.unanswered!(nightId) : null), [organize, nightId, asking]);
  const count = useAnswer<number | null>(ask, null, "Could not count who hasn't said", seen);
  return asking ? count : null;
}
