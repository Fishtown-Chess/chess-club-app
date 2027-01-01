// A season's trophies and awards as the app shows them: who holds which, the words for each, when
// an organizer is offered "Award the trophies", how the reveal runs, and which reveals this device
// has watched. Who gets what is the database's (award_season()); nothing here decides it. No React
// and no Supabase, so it is tested on its own.
import { AWARD_MIN_GAMES, NEMESIS_MIN_DECIDED, type PodiumPlace } from "@fscc/rules";
import { clubDate, formatPoints } from "../events/events";
import type { Season, SeasonTable } from "../events/season";

export type Metal = "gold" | "silver" | "bronze";

const METALS: Record<PodiumPlace, Metal> = { 1: "gold", 2: "silver", 3: "bronze" };

/** A place's metal: first is gold, second silver, third bronze. */
export function metalOf(place: PodiumPlace): Metal {
  return METALS[place];
}

/** A metal as a word at the start of a line: "Gold". */
export const METAL_WORDS: Record<Metal, string> = { gold: "Gold", silver: "Silver", bronze: "Bronze" };

/** What a trophy is called, for a screen reader: "Gold trophy". */
export function trophyName(metal: Metal): string {
  return `${METAL_WORDS[metal]} trophy`;
}

/** One trophy: a player's place in a season's top three, with the points it was won with. */
export interface Trophy {
  userId: string;
  displayName: string;
  place: PodiumPlace;
  points: number;
  nightsPlayed: number;
}

/** A season award and who it names. Players level on one share it, each with a row of their own. */
export type SeasonAward =
  | { award: "rating_gain"; userId: string; displayName: string; from: number; to: number; games: number }
  | { award: "meetups"; userId: string; displayName: string; meetups: number }
  | { award: "games"; userId: string; displayName: string; games: number }
  | {
      award: "nemesis";
      /** The two players, in the order of their names. */
      pair: [{ userId: string; displayName: string; wins: number }, { userId: string; displayName: string; wins: number }];
      /** The games between them, draws included. */
      games: number;
    };

export type AwardKind = SeasonAward["award"];

/** What a season was awarded. `awardedAt` is null, and both lists empty, until an organizer awards it. */
export interface SeasonHonours {
  /** ISO timestamp. */
  awardedAt: string | null;
  trophies: Trophy[];
  awards: SeasonAward[];
}

export const NOT_AWARDED: SeasonHonours = { awardedAt: null, trophies: [], awards: [] };

/** A season the player won something in, for their card. */
export interface CardSeasonRef {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
}

/** What a player's card shows: their trophies and their awards, the newest season first. */
export interface PlayerHonours {
  trophies: { season: CardSeasonRef; place: PodiumPlace }[];
  awards: { season: CardSeasonRef; award: AwardKind }[];
}

export const NO_HONOURS: PlayerHonours = { trophies: [], awards: [] };

/** The season whose trophies were awarded most recently, for the card on Home. */
export interface AwardedSeason {
  seasonId: string;
  name: string;
  /** ISO timestamp. */
  awardedAt: string;
}

/** Why the database refused "Award the trophies". */
export type AwardRefusalReason = "not-yours" | "not-over" | "meetup-not-closed" | "already" | "nobody" | "not-swiss";

export class AwardRefused extends Error {
  constructor(
    readonly reason: AwardRefusalReason,
    message = "The season's trophies could not be awarded.",
  ) {
    super(message);
    this.name = "AwardRefused";
  }
}

/** The database's code for each refusal of award_season(). */
export const AWARD_REFUSALS: Readonly<Record<string, AwardRefusalReason>> = {
  "42501": "not-yours",
  FSN11: "not-swiss",
  FSN12: "not-over",
  FSN13: "meetup-not-closed",
  FSN14: "already",
  FSN15: "nobody",
};

/** What the sheet says when the database says no. Each says what happened and what to do next. */
export const REFUSAL_WORDS: Record<AwardRefusalReason, string> = {
  "not-yours": "Only an organizer of this league can award its trophies. One of its organizers or an admin can.",
  "not-over": "The season's last day hasn't come yet. The trophies can be awarded from that day on.",
  "meetup-not-closed": "A meetup of this season is still open or a draft. Close it, or delete the draft, then award the trophies.",
  already: "The trophies have already been awarded. Reload to see them.",
  nobody: "Nobody has season points yet, so there is nobody to give a trophy to.",
  "not-swiss": "Trophies are for a Swiss season for now.",
};

export interface TrophyStore {
  /** A season's trophies and awards as the viewer may read them; NOT_AWARDED before it is awarded. */
  loadHonours(seasonId: string): Promise<SeasonHonours>;
  /** Who would get which trophy if the season were awarded now, as the database ranks them. */
  loadPodium(seasonId: string): Promise<Trophy[]>;
  /**
   * The awards the season would get if it were awarded now, as the database works them out, for
   * the sheet that asks first. Only for someone who could award the season: empty for anyone else.
   */
  loadAwardsDue(seasonId: string): Promise<SeasonAward[]>;
  /** Awards the season's trophies and works out its awards, once. Throws AwardRefused when the database says no. */
  award(seasonId: string): Promise<void>;
  /** A player's trophies and awards, for their card. */
  loadPlayerHonours(userId: string): Promise<PlayerHonours>;
  /** The season awarded most recently, or null when none has been, or the viewer may not read them. */
  loadLatestAwarded(): Promise<AwardedSeason | null>;
}

/**
 * Whether "Award the trophies" is offered: to someone who runs the season's league, for a Swiss
 * season whose last day has come on the club's clock, with a table, none of its meetups still
 * open, and not awarded already. The database checks the same and more (a draft the page cannot
 * see), and is the one that decides.
 */
export function awardOffered(table: Pick<SeasonTable, "season" | "standings" | "openNights">, honours: SeasonHonours, runsIt: boolean, now: Date): boolean {
  const { season } = table;
  return (
    runsIt &&
    honours.awardedAt === null &&
    (season.format ?? "swiss") === "swiss" &&
    clubDate(now) >= season.endsOn &&
    table.openNights.length === 0 &&
    table.standings.some((row) => row.points > 0)
  );
}

/** Trophies in the order they are read out: first, second, third, and by name within a place. */
export function inOrder(trophies: readonly Trophy[]): Trophy[] {
  return [...trophies].sort((a, b) => a.place - b.place || a.displayName.localeCompare(b.displayName));
}

/**
 * The trophies as they stand together: silver on the left, gold in the middle, bronze on the right.
 * A place two players share stands side by side.
 */
export function standingTogether(trophies: readonly Trophy[]): Trophy[] {
  const of = (place: PodiumPlace) => inOrder(trophies).filter((trophy) => trophy.place === place);
  return [...of(2), ...of(1), ...of(3)];
}

/** "124 pts", as the season's table writes points. */
export function ptsOf(points: number): string {
  return `${formatPoints(points)} pts`;
}

const PLACE_WORDS: Record<PodiumPlace, string> = { 1: "First", 2: "Second", 3: "Third" };

/** "Ana, Bo and Cy". */
export function namesTogether(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)!}`;
}

/**
 * The result in plain words, which a screen reader reads once: "First: Ana Quinn, 124 points.
 * Second: Bo Li, 110 points. Third: Cy Park, 96 points." A shared place names everyone in it.
 */
export function resultInWords(trophies: readonly Trophy[]): string {
  const sentences: string[] = [];
  for (const place of [1, 2, 3] as const) {
    const there = inOrder(trophies).filter((trophy) => trophy.place === place);
    if (there.length === 0) continue;
    const points = formatPoints(there[0]!.points);
    const unit = there[0]!.points === 1 ? "point" : "points";
    sentences.push(`${PLACE_WORDS[place]}: ${namesTogether(there.map((trophy) => trophy.displayName))}, ${points} ${unit}${there.length > 1 ? " each" : ""}.`);
  }
  return sentences.join(" ");
}

/** The awards in the order the page lists them, with the heading each goes under. */
export const AWARD_TITLES: Record<AwardKind, string> = {
  rating_gain: "Highest rating gain",
  meetups: "Most meetups attended",
  games: "Most rated games",
  nemesis: "Arch nemesis",
};
export const AWARD_ORDER: readonly AwardKind[] = ["rating_gain", "meetups", "games", "nemesis"];

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A rise as a share of where it began, to the nearest whole percent: "10%". */
export function gainPercent(from: number, to: number): string {
  return `${Math.round(((to - from) / from) * 100)}%`;
}

/** One award's line: who, and what they did. */
export function awardLine(award: SeasonAward): string {
  switch (award.award) {
    case "rating_gain":
      return `${award.displayName}, up ${gainPercent(award.from, award.to)}: ${award.from} to ${award.to} over ${count(award.games, "rated game", "rated games")}`;
    case "meetups":
      return `${award.displayName}, ${count(award.meetups, "meetup", "meetups")}`;
    case "games":
      return `${award.displayName}, ${count(award.games, "game", "games")}`;
    case "nemesis": {
      const [one, other] = award.pair;
      const over = `over ${count(award.games, "game", "games")}`;
      if (one.wins === other.wins) return `${one.displayName} and ${other.displayName}, ${count(one.wins, "win", "wins")} each ${over}`;
      const [ahead, behind] = one.wins > other.wins ? [one, other] : [other, one];
      return `${ahead.displayName} and ${behind.displayName}, ${ahead.wins} wins to ${behind.wins} ${over}`;
    }
  }
}

/**
 * The awards under their headings, in the page's order: an award nobody won is left out. Players
 * who share the meetups or the games are one line, "Ana, Bo and Cy, 8 meetups each", since they
 * are level on the same number; a shared rating gain or nemesis keeps a line for each.
 */
export function awardsByKind(awards: readonly SeasonAward[]): { kind: AwardKind; title: string; lines: string[] }[] {
  return AWARD_ORDER.flatMap((kind) => {
    const won = awards.filter((award) => award.award === kind);
    const [first] = won;
    if (!first) return [];
    const shared = won.length > 1 && (first.award === "meetups" || first.award === "games");
    const lines = shared
      ? [
          `${namesTogether(won.flatMap((award) => (award.award === "nemesis" ? [] : [award.displayName])).sort((a, b) => a.localeCompare(b)))}, ${
            first.award === "meetups" ? count(first.meetups, "meetup", "meetups") : count(first.games, "game", "games")
          } each`,
        ]
      : won.map(awardLine).sort((a, b) => a.localeCompare(b));
    return [{ kind, title: AWARD_TITLES[kind], lines }];
  });
}

/** What the sheet says of an award nobody qualifies for. */
export const NOBODY_QUALIFIES = "Nobody qualifies this season.";

/**
 * All four awards for the sheet that asks before awarding, in the page's order and the page's
 * words, so the organizer reads what everyone will. An award nobody qualifies for keeps its
 * heading, with a plain line saying so.
 */
export function awardsToConfirm(awards: readonly SeasonAward[]): { kind: AwardKind; title: string; lines: string[] }[] {
  const won = awardsByKind(awards);
  return AWARD_ORDER.map((kind) => won.find((row) => row.kind === kind) ?? { kind, title: AWARD_TITLES[kind], lines: [NOBODY_QUALIFIES] });
}

/** How each award is won, for the fold under them. The numbers are the rule's own. */
export const HOW_THE_AWARDS_WORK: readonly string[] = [
  `Each award is for a player with at least ${AWARD_MIN_GAMES} rated games in the season.`,
  "Highest rating gain is the club rating that rose the most over the season, as a share of where it started.",
  "Most meetups attended counts the league meetups of the season a player played in, the same number as beside their name in the table. Most rated games counts games played to a result.",
  `Arch nemesis is the two players whose games against each other came out closest to even: at least ${NEMESIS_MIN_DECIDED} of them won by one or the other, and their wins no more than one apart.`,
  "Players level on an award share it. A player who hides their rating is left out of the rating gain and the rated games. The awards are worked out once, when the trophies are awarded, and stay as they were.",
];

// The reveal -----------------------------------------------------------------------------------------

/** The reveal's steps, in order: nothing yet, then each metal as it rises in, then all three standing. */
export type RevealStep = "start" | "bronze" | "silver" | "gold" | "together";

/** When each step begins, in milliseconds from the start: about six seconds in all. */
export const REVEAL_AT: readonly { step: RevealStep; at: number }[] = [
  { step: "bronze", at: 300 },
  { step: "silver", at: 2000 },
  { step: "gold", at: 3700 },
  { step: "together", at: 5700 },
];

const SHOWN_FROM: Record<Metal, RevealStep[]> = {
  bronze: ["bronze", "silver", "gold", "together"],
  silver: ["silver", "gold", "together"],
  gold: ["gold", "together"],
};

/** Whether a metal is on the stage at a step: bronze first, then silver, then gold. */
export function onStage(metal: Metal, step: RevealStep): boolean {
  return SHOWN_FROM[metal].includes(step);
}

/** Whether the browser was asked to keep things still. A browser that cannot say is taken to want stillness. */
export function motionAllowed(): boolean {
  if (typeof window.matchMedia !== "function") return false;
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Watched, on this device --------------------------------------------------------------------------------

const WATCHED_KEY = "fscc-trophies-watched";

type Kept = Pick<Storage, "getItem" | "setItem">;

function watchedSeasons(storage: Kept | null): string[] {
  try {
    const kept: unknown = JSON.parse(storage?.getItem(WATCHED_KEY) ?? "[]");
    return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/** Whether this device has watched a season's reveal. A browser that keeps nothing has watched none. */
export function hasWatched(storage: Kept | null, seasonId: string): boolean {
  return watchedSeasons(storage).includes(seasonId);
}

/** Remembers that this device watched a season's reveal. Says nothing when the browser keeps nothing. */
export function rememberWatched(storage: Kept | null, seasonId: string): void {
  try {
    const seasons = watchedSeasons(storage);
    if (!seasons.includes(seasonId)) storage?.setItem(WATCHED_KEY, JSON.stringify([...seasons, seasonId]));
  } catch {
    // Storage is full or closed to the page: the reveal plays again next time, which is no harm.
  }
}

/** The browser's storage that outlasts the tab, or null where it is closed to the page. */
export function deviceStorage(): Kept | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** How long after the award the card on Home goes on pointing to a reveal nobody on this device watched. */
export const HOME_CARD_DAYS = 30;

/**
 * Whether Home shows "[Season] is over. See who won.": the newest awarded season, until this device
 * has watched its reveal, and for thirty days at most, so a phone that is new to the app next year
 * is not sent to a season long over.
 */
export function homeCardDue(latest: AwardedSeason | null, storage: Kept | null, now: Date): boolean {
  if (!latest || hasWatched(storage, latest.seasonId)) return false;
  return now.getTime() - Date.parse(latest.awardedAt) < HOME_CARD_DAYS * 24 * 60 * 60_000;
}

/** Where a season's page is. */
export function seasonPath(season: Pick<Season, "id"> | string): string {
  return `/season/${typeof season === "string" ? season : season.id}`;
}
