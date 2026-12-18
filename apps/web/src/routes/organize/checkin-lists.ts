// The check-in list's rules that need no React: where a tap's line goes in a list, how a row is
// marked for the keyboard, and what the sheet says before a waiting player is moved up.
import type { Attendee, BoardPlayer, Tonight } from "../../events/events";
import type { JustDone } from "../../organize/organize";

/** The lists a player can be tapped out of: here, left, said they're coming, waiting, and the search's. */
export type ListName = "here" | "left" | "coming" | "waiting" | "found";

/**
 * A list's rows, with the line for anyone the organizer's tap has just moved out of it, at the
 * place their row had: the lists are in name order. The line stands in for the row, so
 * nothing else in the list moves until it goes.
 */
export function withLines(list: ListName, rows: readonly Attendee[], done: readonly JustDone[]): (Attendee | JustDone)[] {
  const all: (Attendee | JustDone)[] = [...rows];
  const nameOf = (row: Attendee | JustDone) => ("userId" in row ? row.displayName : (row.name ?? ""));
  for (const line of done) {
    if (!line.detail.endsWith(`:${list}`) || rows.some((row) => `person-${row.userId}` === line.key)) continue;
    const next = all.findIndex((row) => nameOf(row).localeCompare(nameOf(line)) > 0);
    all.splice(next === -1 ? all.length : next, 0, line);
  }
  return all;
}

/**
 * A player's row in one of the lists, marked so the night page can put the keyboard back on it when
 * an Undo puts the player back where the tap took them from.
 */
export const rowOf = (userId: string, list: ListName) => ({ "data-row": `person-${userId}:${list}`, tabIndex: -1 });

/**
 * What the sheet says before a waiting player is moved up: who they go ahead of, and whether it
 * takes the night over its limit. The database does it and audits it (move_up()).
 */
export function movingUp(
  who: BoardPlayer,
  place: number,
  waitlist: readonly BoardPlayer[],
  spaces: NonNullable<Tonight["spaces"]> | null,
  full: boolean,
): { question: string; lines: string[] } {
  const ahead = waitlist.slice(0, place - 1).map((person) => person.displayName);
  const passed =
    ahead.length === 0
      ? null
      : ahead.length <= 2
        ? `${ahead.join(" and ")} ${ahead.length === 1 ? "has" : "have"} waited longer, and ${ahead.length === 1 ? "stays" : "stay"} on the waitlist.`
        : `${ahead.length} players have waited longer, and stay on the waitlist.`;
  const limit = spaces && full ? `All ${spaces.limit} spaces are taken, so this takes the meetup over its limit.` : null;
  return { question: `Move ${who.displayName} up into a space?`, lines: [limit, passed, "It goes in the audit log."].filter((line) => line !== null) };
}
