// The end-of-night card (phase 1): the last thing a player sees after their last game of the
// night. Its lines are pure functions in @fscc/rules (end-of-night.ts), which the tests share; this
// module turns the app's nights into what those functions take: when the card is due, who the
// player met tonight, where they stand for the next night, and the club-time words for its date.
// No React components here, and no Supabase: EventStore.loadEndOfNight reads what it needs.
import { createContext } from "react";
import { endOfNightCard, whoIsComing, type EndOfNightCard, type NextNightPlace, type Opponent } from "@fscc/rules";
import { clubTimeZone } from "../club/club";
import { yourRound, type EventStore, type Night, type Tonight } from "../events/events";
import { yourSpace } from "../events/spaces";

/** What the card needs beyond tonight's night, as EventStore.loadEndOfNight reads it. */
export interface EndOfNightFacts {
  /** The player's setting on their profile (profiles.end_of_night_card). Off: no card. */
  on: boolean;
  /** Nights at the club the player played before tonight's. */
  nightsBefore: number;
  /** Nights of tonight's season they played before tonight's; null when tonight is in no season. */
  seasonNightsBefore: number | null;
  /** Games they played before tonight, byes left out. */
  gamesBefore: number;
  /**
   * The next open night after tonight's, with its list and waitlist, as Tonight reads a night.
   * Null when none is open yet: a draft is the organizers' own, and players never see one.
   */
  next: Tonight | null;
}

/** The night the card is about, as loadEndOfNight takes it. */
export type EndOfNightNight = Pick<Night, "id" | "startsAt">;

/**
 * Whether tonight is over for the player, so the card is due: they played tonight, and the
 * organizer closed the night, or they tapped "I'm leaving", or their game in the night's last round
 * has a result (a bye or sitting out that round counts too). A casual night has no last round, so
 * there it waits for "I'm leaving" or the close.
 */
export function endOfNightDue(tonight: Tonight, userId: string): boolean {
  const { night, rounds } = tonight;
  const played = rounds.some((round) => round.boards.some((board) => board.white.userId === userId || board.black?.userId === userId));
  if (!played) return false;
  if (night.status === "closed") return true;
  if (night.status !== "open") return false;
  const mine = tonight.attendees.find((person) => person.userId === userId);
  if (mine && !mine.checkedIn && mine.leftAfterRound != null) return true;
  const last = rounds.at(-1)!;
  if (night.format === "casual" || night.rounds === null || last.number < night.rounds) return false;
  const yours = yourRound(tonight, userId)!;
  if (yours.kind === "playing") return yours.result !== null && yours.noShowClaim === null;
  return yours.kind !== "not-checked-in";
}

/** The people the player met across the board tonight, in the order they played them. Byes have nobody. */
export function opponentsTonight(tonight: Tonight, userId: string): Opponent[] {
  return tonight.rounds.flatMap((round) =>
    round.boards.flatMap((board) => {
      if (board.black === null) return [];
      if (board.white.userId === userId) return [{ id: board.black.userId, name: board.black.displayName }];
      if (board.black.userId === userId) return [{ id: board.white.userId, name: board.white.displayName }];
      return [];
    }),
  );
}

/** Who has counted in for a night: on its list, or waiting for a space. */
export function countedIn(night: Tonight): Set<string> {
  return new Set([
    ...night.attendees.filter((person) => person.signedUp || person.checkedIn).map((person) => person.userId),
    ...(night.spaces?.waiting ?? []).map((person) => person.userId),
  ]);
}

/** Where the player stands for the next night, as Tonight's own card would put it. */
export function placeFor(next: Tonight, userId: string): NextNightPlace {
  const space = yourSpace(next, userId);
  if (space.kind === "waiting" || space.kind === "room" || space.kind === "full") return space;
  if (space.kind === "in") return { kind: "in" };
  // No limit, or checked in already.
  const mine = next.attendees.find((person) => person.userId === userId);
  return mine?.signedUp || mine?.checkedIn ? { kind: "in" } : { kind: "room" };
}

const words = (iso: string, options: Intl.DateTimeFormatOptions, locale = "en-US") =>
  new Intl.DateTimeFormat(locale, { timeZone: clubTimeZone(), ...options }).format(new Date(iso));

/** "Wednesday 25 Nov", in the club's time. */
export function dayWords(iso: string): string {
  const weekday = words(iso, { weekday: "long" });
  const day = words(iso, { day: "numeric" });
  const month = words(iso, { month: "short" });
  return `${weekday} ${day} ${month}`;
}

/** "7 PM" on the hour, "7:30 PM" otherwise, in the club's time. */
export function timeWords(iso: string): string {
  return words(iso, { hour: "numeric", minute: "2-digit" }).replace(":00", "");
}

/** The card for the player, from tonight and what loadEndOfNight read. Null when they turned it off. */
export function cardFor(tonight: Tonight, facts: EndOfNightFacts, userId: string): EndOfNightCard | null {
  const opponents = opponentsTonight(tonight, userId);
  const { next } = facts;
  return endOfNightCard({
    on: facts.on,
    nightsBefore: facts.nightsBefore,
    seasonNightsBefore: facts.seasonNightsBefore,
    gamesBefore: facts.gamesBefore,
    gamesTonight: opponents.length,
    coming: next ? whoIsComing(opponents, countedIn(next), userId) : [],
    next: next
      ? {
          day: dayWords(next.night.startsAt),
          time: timeWords(next.night.startsAt),
          casual: next.night.format === "casual",
          you: placeFor(next, userId),
        }
      : null,
  });
}

/**
 * Tonight hands the home screen's cards (HomeCards) the night when the card is due, and null
 * otherwise. HomeCards shows it where the night's question is, never both at once: the
 * question first, then this.
 */
export const EndOfNightDue = createContext<{
  events: EventStore;
  tonight: Tonight;
  /**
   * The screen lists the meetups coming up right under the night's result, with the same sign-up:
   * on a closed night. The card then keeps its own lines and leaves the next night to it.
   */
  nextBelow?: boolean;
} | null>(null);
