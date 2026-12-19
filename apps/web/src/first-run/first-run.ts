// "How tonight works", headed "How the night works": what a new player is told once, straight after the profile screen
// every new account sees once. The words live here, with no React, so they can be
// tested on their own. HowTonightWorks.tsx shows them.
//
// Nothing about having seen it is kept, on the phone or in the database. The screen is the step
// after a new account's first save of its profile, and that save happens once for an account,
// whichever phone it is made on: the database stamps it (`profiles.confirmed_at`) and never again.
// A second phone signs in to a profile that is already saved, so it goes straight to the home
// screen, and an account that existed before this never sees it at all.
import { clubDate, findsGames, timeControlText, type Night } from "../events/events";

/** Where the profile screen sends a new account after its first save. */
export const FIRST_RUN_PATH = "/welcome";

/**
 * What the profile screen hands on with that step. The screen shows only for a visit that carries
 * it, so typing the address, or coming back to it later, goes to the home screen.
 */
export const FIRST_RUN_STATE = { firstRun: true } as const;

/** Whether the router's state for this page is the one the profile screen hands on. */
export function isFirstRun(state: unknown): boolean {
  return typeof state === "object" && state !== null && (state as { firstRun?: unknown }).firstRun === true;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "10+0", "5+3": the night's time control as chess writes it. */
const clock = timeControlText;

/**
 * The page's heading. The same whatever the night, so it does not change under the player when
 * the night arrives: the screen shows it, and its button, before the night has loaded.
 */
export const HEADING = "How the meetup works";

/** For a player not checked in once the last round is paired: here, and on the home screen. */
export const NO_GAME_LEFT = "The last round has been paired, so there's no game left for you today.";

/**
 * Which rounds a player who has not checked in yet plays, once `paired` of the night's `rounds` are
 * paired. Before round 1 is paired: every round. After it, the next pairing takes everyone checked
 * in by then, a late arrival too, and the rounds already paired go on without them (scoring them
 * nothing): so they play from the next round. Once the last round is paired none is left.
 */
function whichRounds(paired: number, rounds: number | null): string {
  if (paired === 0) return "Win or lose, you're in every round.";
  if (rounds !== null && paired >= rounds) return NO_GAME_LEFT;
  return `Round ${paired} has been paired, so once you check in you play from round ${paired + 1}. Win or lose, you're in every round after that.`;
}

/**
 * Three short lines, read from the night the home screen will show: how long it is (its rounds and
 * its clock), how you find your board, how you report a result. A night that is over or
 * cancelled, or no night at all, gets the same lines without the numbers, rather than numbers
 * from a night the player is not coming to. A night with a limit has a fourth, about what a full
 * night means.
 *
 * `paired` is how many of the night's rounds are paired already. A new account made while the
 * night is under way is a late arrival, and is told the round they play from, not every round.
 */
export function howItWorks(night: Night | null, now: Date, paired = 0): readonly string[] {
  const ahead = night !== null && night.status === "open" ? night : null;
  // A night under way is tonight's, after midnight too.
  const tonight = ahead !== null && (paired > 0 || clubDate(new Date(ahead.startsAt)) === clubDate(now));
  const when = tonight ? "Today" : "The next meetup";
  let length: string;
  if (ahead === null) length = "A club meetup is a few rounds, one game each round.";
  else if (findsGames(ahead)) length = `${when} is a social meetup: a board to start, then play whoever's free, or let the app find you someone.`;
  else if (ahead.format === "casual") length = `${when} is a casual meetup: one board to start, then play whoever's free.`;
  else if (ahead.format === "ladder") length = `${when} is a Ladder meetup, ${clock(ahead.timeControl)}.`;
  else if (ahead.rounds === null) length = `${when} is a few rounds, ${clock(ahead.timeControl)}.`;
  else length = `${when} is ${plural(ahead.rounds, "round", "rounds")}, ${clock(ahead.timeControl)}.`;
  // With no game left tonight, checking in is for the next night.
  const noneLeft = ahead !== null && ahead.rounds !== null && paired >= ahead.rounds;
  // A casual night has no rounds and no results, and whoever checks in after the
  // start still gets a board: its lines say that, paired or not.
  const lines =
    ahead?.format === "casual"
      ? [length, "Check in when you're here. The Meetup screen shows your first board and who you're playing.", "Nothing is rated, and there's nothing to report."]
      : [
          `${length} ${ahead === null ? whichRounds(0, null) : whichRounds(paired, ahead.rounds)}`,
          `${noneLeft ? "Next time, check in" : "Check in"} when you're here. Each round, the Meetup screen shows your board number and who you're playing.`,
          "After your game, one of you reports the result in the app.",
        ];
  if (ahead?.spaces == null) return lines;
  const spaces = plural(ahead.spaces, "space", "spaces");
  return [...lines, `${when} has ${spaces}. Once they're taken, you can join the waitlist, and the first in line gets a space when someone can't make it.`];
}
