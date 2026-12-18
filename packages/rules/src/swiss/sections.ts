/**
 * Rating sections on a Swiss night.
 *
 * An organizer can split a big night in two at a club rating, so that newcomers are not paired
 * with the strongest players in round 1. Each section is a Swiss of its own: paired, scored and
 * tabled apart, with its own bye, requested byes and accelerated pairings. Round 1 is paired for
 * the whole room at once, since it places everyone; from round 2 each section has rounds of its
 * own and moves on as soon as it is settled, without waiting for the other. The night still closes once, when both are done.
 *
 * The split is `settings.split_rating`, a whole club rating from 100 to 3000. A player at or above
 * it is in section 1, "Open"; a player below it in section 2, "Under 1000". Who is in which section
 * is decided when they are first paired, from their club rating at the start of the night, and
 * kept for the rest of it, so a result during the night never moves anyone. A late arrival joins
 * by their rating when they are first paired.
 *
 * A night's history here is every round of it, each section's tagged with `section`
 * (`SwissRound.section`). A round with no section is read as the whole room's, each section
 * taking its own players' part of it.
 *
 * Everything here is pure: `pair-round`, `close-night`, `recompute-standings`, `night-status`
 * and the demo all call it, so they agree by construction.
 */
import type { PlayerId } from "../types.ts";
import { sittingOut, type ByeRequest } from "./byes.ts";
import { checkNight, SwissPairingError, type SwissPairingOptions, type SwissPairings, type SwissPlayer, type SwissRound } from "./pairing.ts";
import { pairNightRound, roundRobinSeats } from "./round-robin.ts";
import { swissNightResults, type SwissNightResult } from "./standings.ts";
import type { PerGamePoints } from "../season.ts";

/** The lowest club rating a night can be split at. The database refuses lower, as it does for an outside rating. */
export const SPLIT_RATING_MIN = 100;

/** The highest club rating a night can be split at. */
export const SPLIT_RATING_MAX = 3000;

/** What the night form offers as the split when an organizer first picks two sections. */
export const DEFAULT_SPLIT_RATING = 1000;

/**
 * The club rating a Swiss night is split at, from its stored `settings`: `split_rating`, a whole
 * number from `SPLIT_RATING_MIN` to `SPLIT_RATING_MAX`. Null for a night of one section, which is
 * every night until an organizer chooses two, and for anything that is not such a number: the
 * database refuses one, so that is a row from before the rule or one put together by hand.
 */
export function splitRating(settings: unknown): number | null {
  if (settings === null || typeof settings !== "object" || Array.isArray(settings)) return null;
  const split = (settings as Record<string, unknown>).split_rating;
  return typeof split === "number" && Number.isInteger(split) && split >= SPLIT_RATING_MIN && split <= SPLIT_RATING_MAX
    ? split
    : null;
}

/** One section of a night: 1 is the top. */
export interface NightSection {
  number: number;
  /** What the room calls it: "Open", "Under 1000". */
  label: string;
}

/** The two sections of a night split at `split`: "Open" on top, then "Under" the split. */
export function nightSections(split: number): NightSection[] {
  return [
    { number: 1, label: "Open" },
    { number: 2, label: `Under ${split}` },
  ];
}

/** The section a club rating puts a player in: 1 at or above the split, 2 below it. */
export function sectionFor(rating: number, split: number): number {
  return rating >= split ? 1 : 2;
}

/**
 * Everyone's section: the one they were placed in, if they have been (`placed`, read back from
 * the night), and otherwise the one their rating puts them in now. `players` is everyone who has
 * been part of the night, as `pairSwissRound()` takes them.
 */
export function placeInSections(
  players: readonly SwissPlayer[],
  placed: ReadonlyMap<PlayerId, number>,
  split: number,
): Map<PlayerId, number> {
  return new Map(players.map((player) => [player.id, placed.get(player.id) ?? sectionFor(player.rating, split)]));
}

/**
 * The night so far as one section saw it: its own rounds, and its players' part of any round that
 * is no section's, their games, byes and requested byes. A round of another section is not its. A
 * player is in one section all night, so a game has both players in it or neither. With no
 * `section`, every round is read by its players alone, as before sections had rounds of their own.
 */
export function sectionHistory(history: readonly SwissRound[], members: ReadonlySet<PlayerId>, section?: number): SwissRound[] {
  return history
    .filter((round) => section === undefined || round.section === undefined || round.section === section)
    .map((round) => {
      const requested = (round.requestedByes ?? []).filter((id) => members.has(id));
      return {
        games: round.games.filter((game) => members.has(game.white)),
        byes: round.byes.filter((id) => members.has(id)),
        ...(requested.length > 0 ? { requestedByes: requested } : {}),
      };
    });
}

/** One section's part of the next round. */
export interface SectionPairings extends SwissPairings {
  section: number;
}

/** What `pairSectionedRound()` is told besides the night. */
export interface SectionedPairingOptions extends Pick<SwissPairingOptions, "totalRounds" | "accelerated"> {
  /** The requested byes still waiting for their rounds; each section takes its own. */
  byeRequests?: readonly ByeRequest[];
}

/** The players of one section, and its night so far. */
function sectionOfNight(
  players: readonly SwissPlayer[],
  history: readonly SwissRound[],
  sectionOf: ReadonlyMap<PlayerId, number>,
  section: number,
): { players: SwissPlayer[]; history: SwissRound[] } {
  const members = players.filter((player) => sectionOf.get(player.id) === section);
  return { players: members, history: sectionHistory(history, new Set(members.map((player) => player.id)), section) };
}

/**
 * Round 1 of a night in sections, or any round both sections pair at once: each section paired on
 * its own by `pairSection()`, top first. `sections` is the night's, and a section is answered even
 * when nobody in it plays this round. A night in sections is never a round robin.
 *
 * `sectionOf` gives every player's section (`placeInSections()`). Throws `SwissPairingError` for
 * what `pairSwissRound()` throws for, other than too few players in a section, and when a player
 * is in no section of the night (`unknown-player`).
 */
export function pairSectionedRound(
  players: readonly SwissPlayer[],
  history: readonly SwissRound[],
  sectionOf: ReadonlyMap<PlayerId, number>,
  sections: readonly NightSection[],
  options: SectionedPairingOptions = {},
): SectionPairings[] {
  checkNight(players, history);
  const numbers = new Set(sections.map((section) => section.number));
  for (const player of players) {
    if (!numbers.has(sectionOf.get(player.id) ?? 0)) {
      throw new SwissPairingError("unknown-player", `Player ${player.id} is in no section of the meetup.`);
    }
  }
  return sections.map(({ number }) => pairSection(players, history, sectionOf, number, options));
}

/**
 * One section's next round, as `pairNightRound()` pairs a night, from the section's players and
 * its own rounds alone (`sectionHistory()`): its own bye, its own requested byes and, when the night
 * asks for them, its own accelerated pairings, whose halves are the section's. The
 * round is the one after the section's latest, whatever the other section has paired. A section
 * with one player left to pair gives them the bye, as an odd room does; with nobody, it has no
 * boards.
 *
 * `players` and `history` may be the whole night's; everyone `sectionOf` does not put in `section`
 * is left out. Throws `SwissPairingError` for what `pairSwissRound()` throws for, other than too
 * few players.
 */
export function pairSection(
  players: readonly SwissPlayer[],
  history: readonly SwissRound[],
  sectionOf: ReadonlyMap<PlayerId, number>,
  section: number,
  options: SectionedPairingOptions = {},
): SectionPairings {
  const part = sectionOfNight(players, history, sectionOf, section);
  const round = part.history.length + 1;
  const ids = new Set(part.players.map((player) => player.id));
  const requests = (options.byeRequests ?? []).filter((request) => ids.has(request.player));
  const here = part.players.filter((player) => !player.out);
  const out = new Set(sittingOut(requests, round, here.map((player) => player.id)));
  const playing = here.filter((player) => !out.has(player.id));
  if (playing.length < 2) {
    checkNight(part.players, part.history);
    return {
      section,
      boards: [],
      bye: playing[0]?.id ?? null,
      requestedByes: roundRobinSeats(here).filter((id) => out.has(id)),
    };
  }
  const { boards, bye, requestedByes } = pairNightRound(part.players, part.history, {
    ...(options.totalRounds === undefined ? {} : { totalRounds: options.totalRounds }),
    ...(requests.length > 0 ? { byeRequests: requests } : {}),
    ...(options.accelerated ? { accelerated: true } : {}),
  });
  return { section, boards, bye, requestedByes };
}

/** One player's finished night in a night of sections: their section's place, and the section. */
export interface SectionNightResult extends SwissNightResult {
  section: number;
}

/**
 * A finished night in sections: each section's results by `swissNightResults()`, from its own
 * games, with places from 1 in each, top section first. Season points are per game, so a player
 * earns the same for the same results whatever their section.
 */
export function sectionedNightResults(
  players: readonly SwissPlayer[],
  history: readonly SwissRound[],
  sectionOf: ReadonlyMap<PlayerId, number>,
  sections: readonly NightSection[],
  points?: Readonly<PerGamePoints>,
): SectionNightResult[] {
  return sections.flatMap(({ number }) => {
    const part = sectionOfNight(players, history, sectionOf, number);
    return swissNightResults(part.players, part.history, points).map((result) => ({ ...result, section: number }));
  });
}
