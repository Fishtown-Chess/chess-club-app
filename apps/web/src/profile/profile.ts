// A player's own profile: what they can set about themselves.
// The form's rules live here, with no React and no Supabase, so they can be tested on their own.
import type { HeardSource } from "../came-back/heard";
import { CLOSED_NIGHT_STAYS_HOURS } from "../events/events";
import type { CardGamesPage, PlayerCard } from "./card";
import type { HistoryPage, HistoryQuery } from "./history";

/** Where an outside rating comes from. Matches the database's rating_source type. */
export type RatingSource = "uscf" | "chesscom_rapid" | "lichess_rapid" | "other";

export const RATING_SOURCES: readonly { value: RatingSource; label: string }[] = [
  { value: "chesscom_rapid", label: "Chess.com rapid" },
  { value: "lichess_rapid", label: "Lichess rapid" },
  { value: "uscf", label: "USCF" },
  { value: "other", label: "Somewhere else" },
];

export interface Profile {
  displayName: string;
  /** An outside rating and where it is from. Both set or both null. */
  rating: number | null;
  ratingSource: RatingSource | null;
  /**
   * The player hid their club rating from the other players. It still
   * pairs them, organizers still see it, and the player sees it here.
   */
  ratingHidden: boolean;
  /**
   * The end-of-night card shows after the player's last game of a night. On unless they
   * turn it off. Left out where it was not read, and by a save that leaves it as it is.
   */
  endOfNightCard?: boolean;
  /**
   * The calendar emails: a confirmation of each sign-up, a note when a night
   * the player is signed up for moves or is cancelled, one when the waitlist moves them into a
   * space, and a reminder some hours before a night where the club has turned that on. On unless they turn it off, here or
   * with the link in an email. Left out where it was not read, and by a save that leaves it as it is.
   */
  calendarEmails?: boolean;
}

/**
 * What a save writes: the whole profile, or, once the player has a rated game, everything but the
 * outside rating. It only sets where the club rating starts, so after the first rated game
 * it stays as it was, and the database refuses the player's own change to it.
 */
export type ProfileSave = Profile | Omit<Profile, "rating" | "ratingSource">;

/** A profile as it is read: what the player can set, and whether they have ever saved it themselves. */
export interface LoadedProfile extends Profile {
  /** False for a new account until the player's own first save. The database decides it. */
  confirmed: boolean;
}

/** What one rated game did to the player's rating, as rating_history keeps it. */
export interface RatedGame {
  /** The rating before and after the game, in whole points. */
  before: number;
  after: number;
  /** The night it was played on: "+38 tonight" adds up the latest night's games. */
  night: { id: string; startsAt: string };
}

/** How many of the player's last rated games the profile reads with the rating: four nights of five rounds. */
export const RECENT_GAMES = 20;

/** The player's club rating, as the database keeps it. Every game it moved on is in their history (history.ts). */
export interface ClubRatingRecord {
  /** Null before the database has made the rating (it makes it with the profile). */
  rating: number | null;
  /** Rated games the rating rests on. */
  gamesPlayed: number;
  /** True while the rating's deviation is above 110: it is still finding the player's level. */
  provisional: boolean;
  /**
   * The last RECENT_GAMES rated games, oldest first, in the order the database worked the ratings
   * out, so each game's `before` is the `after` of the one before it. Empty before the first.
   */
  recent: RatedGame[];
}

/**
 * What tonight did to the rating, for "+38 tonight" on the profile: the latest night's rated
 * games added up, while that night is still tonight, as the home screen counts it (it started less
 * than CLOSED_NIGHT_STAYS_HOURS ago). Null when it is not, or when the night left the rating where it was.
 */
export function tonightChange(recent: readonly RatedGame[], now: Date): number | null {
  const last = recent.at(-1);
  if (!last) return null;
  // A night played before its stated start is still tonight's: only a night long gone is not.
  if (now.getTime() - Date.parse(last.night.startsAt) >= CLOSED_NIGHT_STAYS_HOURS * 3_600_000) return null;
  const change = recent.filter((game) => game.night.id === last.night.id).reduce((sum, game) => sum + game.after - game.before, 0);
  return change === 0 ? null : change;
}

/**
 * Another member already goes by the name being saved. Two players on one name cannot be told
 * apart on a pairing board, in the standings or in a claim an organizer has to settle, so the
 * second one is asked to add something, usually a last initial.
 */
export class NameTakenError extends Error {
  constructor() {
    super("Another member already goes by that name");
    this.name = "NameTakenError";
  }
}

/** Where profiles are kept. Supabase implements it in supabase-profile.ts; tests pass a fake. */
export interface ProfileStore {
  load(userId: string): Promise<LoadedProfile>;
  /**
   * Throws NameTakenError, and saves nothing, when another member already goes by that name.
   * `agreedTo` is the version of the rules and terms the player agrees to in the same save, which
   * their first save must carry; it throws TermsChangedError when that is not the version
   * the database asks for now.
   */
  save(userId: string, profile: ProfileSave, agreedTo?: number): Promise<void>;
  /**
   * The player agrees to this version of the rules and terms, when asked again. Throws
   * TermsChangedError when it is not the version the database asks for now.
   */
  agree(userId: string, version: number): Promise<void>;
  /** The player's club rating, and what their last rated games did to it. Read-only: the database writes it. */
  loadRating(userId: string): Promise<ClubRatingRecord>;
  /**
   * One page of the signed-in player's own games, newest first, narrowed by a season and by days,
   * with the seasons there are to narrow it by. It takes no player: the history is always
   * the caller's own.
   */
  loadHistory(query: HistoryQuery): Promise<HistoryPage>;
  /**
   * Any player's card: their name, club rating, the line of it night by night, their record
   * and their seasons, as the viewer may read them. Null when there is no such player. Optional:
   * without it there is no card.
   */
  loadCard?(userId: string): Promise<PlayerCard | null>;
  /** The next CARD_PAGE_SIZE of a player's games for their card, newest first, from `offset`. */
  loadCardGames?(userId: string, offset: number): Promise<CardGamesPage>;
  /**
   * On a new account's first save only: how the player heard about the club, if they said.
   * Kept apart from the profile, for organizers and admins to read. Once: an answer that is
   * already there (a second tap, another phone) is not an error.
   */
  saveHeard?(userId: string, source: HeardSource): Promise<void>;
}

/** "+18", "−7", "0": a rating change as the list shows it. */
export function formatChange(change: number): string {
  if (change > 0) return `+${change}`;
  if (change < 0) return `−${-change}`;
  return "0";
}

/** "went up 18", "went down 7", "didn't move": a rating change in words. */
export function changeInWords(change: number): string {
  if (change > 0) return `went up ${change}`;
  if (change < 0) return `went down ${-change}`;
  return "didn't move";
}

/**
 * The database names a new account "Player " plus the first eight characters of its id when the
 * sign-in gave it no name (an email link, as opposed to Google). A player still on that name has
 * not chosen one yet.
 */
export function isDefaultName(displayName: string, userId: string): boolean {
  return displayName === `Player ${userId.slice(0, 8)}`;
}

/**
 * Whether a player still has to go through the profile screen. Every new
 * account does, once: an email sign-in to choose a name, a Google sign-in to check the name Google
 * gave and to see the rating question. The made-up name is checked too, so an account can never
 * get past the screen on it.
 */
export function needsProfile(profile: { displayName: string; confirmed: boolean }, userId: string): boolean {
  return !profile.confirmed || isDefaultName(profile.displayName, userId);
}

export const NAME_MIN = 2;
export const NAME_MAX = 40;
export const RATING_MIN = 100;
export const RATING_MAX = 3000;

/** What the form holds while it is being typed into: everything is text. */
export interface ProfileDraft {
  name: string;
  rating: string;
  source: RatingSource | "";
  /** The switch: hide my rating. */
  hidden: boolean;
  /** The switch: show the end-of-night card. Left out, the save leaves it as it is. */
  card?: boolean;
  /** The switch: send me calendar emails. Left out, the save leaves it as it is. */
  emails?: boolean;
}

export type ProfileProblem = "name-length" | "name-taken" | "rating-range" | "source-missing";

/**
 * Characters that draw nothing: spaces, controls, zero-width spaces and joiners, direction marks,
 * the byte order mark, soft hyphens, variation selectors, tags, and the "blank" letters people use
 * for invisible names (Hangul fillers, the blank braille cell). The database refuses a name made of
 * these alone (has_visible_text() in the database). The list is the same,
 * code point for code point. Here the controls are written \p{Cc}, which is the same range, and the
 * combining marks come first, so ESLint does not read one as an accent on the character before it.
 */
const INVISIBLE =
  /[\u034F\u17B4\u17B5\u180B-\u180F\uFE00-\uFE0F\u{E0100}-\u{E01EF}\p{Cc}\u0020\u00A0\u00AD\u061C\u115F\u1160\u1680\u2000-\u200F\u2028-\u202F\u205F-\u206F\u2800\u3000\u3164\uFEFF\uFFA0\uFFF9-\uFFFB\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0000}-\u{E007F}]/gu;

/** How many characters of a name someone can see. */
export function visibleLength(text: string): number {
  return [...text.replace(INVISIBLE, "")].length;
}

/**
 * White space as Unicode counts it, the no-break spaces included: what a saved name has one of at a
 * time, and none at either end. The database tidies a name it saves by the same list
 * (profiles_name_is_kept_tidy() in the database).
 */
const WHITE_SPACE = /[\t\n\v\f\r\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+/gu;

/** A name as it is saved: each run of white space one space, and none at either end. */
export function tidyName(text: string): string {
  return text.replace(WHITE_SPACE, " ").replace(/^ | $/g, "");
}

/**
 * The characters of INVISIBLE that take up room on a screen: white space, and the blank letters
 * people use for invisible names. In a name's key each run of them is one space; the rest of
 * INVISIBLE takes no room, and is taken out. The database splits has_visible_text()'s list the same
 * way (name_key() in the database).
 */
const TAKES_ROOM = /[\t\n\v\f\r\u0020\u0085\u00A0\u115F\u1160\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u2800\u3000\u3164\uFFA0]+/gu;
const ONE_INVISIBLE = new RegExp(INVISIBLE.source, "u");
const ROOM = new RegExp(TAKES_ROOM.source, "u");

/**
 * What a name reads as, for telling two apart: what takes no room taken out,
 * each run of what takes room one space, none at either end, lower case, and composed (NFC), so an
 * accent typed as its own mark is the accented letter. The database's name_key() is the same, and
 * holds one member to a name by it. Letters of another alphabet that look like these are not caught.
 */
export function nameKey(name: string): string {
  const shown = [...name].filter((char) => ROOM.test(char) || !ONE_INVISIBLE.test(char)).join("");
  return shown.replace(TAKES_ROOM, " ").replace(/^ | $/g, "").toLowerCase().normalize("NFC");
}

/** Whether two names read as the same one, by their keys: capitals, spaces and what draws nothing do not tell players apart. */
export function sameName(a: string, b: string): boolean {
  return nameKey(a) === nameKey(b);
}

export type Checked =
  | { ok: true; profile: Profile }
  | { ok: false; problems: Partial<Record<"name" | "rating" | "source", ProfileProblem>> };

/**
 * The form's rules. They are tighter than the database's (names of 1 to 60, ratings of 100 to 3000)
 * and sit inside them. A blank rating means "no rating", and then the source is dropped too.
 */
export function checkProfile(draft: ProfileDraft): Checked {
  const problems: Partial<Record<"name" | "rating" | "source", ProfileProblem>> = {};

  // Tidied as the database tidies a name it saves, so the name checked is the name kept.
  const displayName = tidyName(draft.name);
  // A zero-width space is not a letter anyone reads, so only what shows counts towards the least.
  // The most is counted as the database's length check counts, by code point, so an emoji is one
  // character, not the two a string's length makes it. The database fits a name that comes with a
  // sign-in to these same limits, so the first save takes it as it is.
  if (visibleLength(displayName) < NAME_MIN || [...displayName].length > NAME_MAX) problems.name = "name-length";

  const ratingText = draft.rating.trim();
  let rating: number | null = null;
  if (ratingText !== "") {
    rating = /^\d+$/.test(ratingText) ? Number(ratingText) : Number.NaN;
    if (!(rating >= RATING_MIN && rating <= RATING_MAX)) problems.rating = "rating-range";
    else if (draft.source === "") problems.source = "source-missing";
  }

  if (problems.name || problems.rating || problems.source) return { ok: false, problems };
  return {
    ok: true,
    profile: {
      displayName,
      rating,
      ratingSource: rating === null || draft.source === "" ? null : draft.source,
      ratingHidden: draft.hidden,
      ...(draft.card === undefined ? {} : { endOfNightCard: draft.card }),
      ...(draft.emails === undefined ? {} : { calendarEmails: draft.emails }),
    },
  };
}

export function draftFrom(profile: Profile, userId: string): ProfileDraft {
  return {
    // Do not offer the made-up name back as if the player had chosen it.
    name: isDefaultName(profile.displayName, userId) ? "" : profile.displayName,
    rating: profile.rating === null ? "" : String(profile.rating),
    source: profile.ratingSource ?? "",
    hidden: profile.ratingHidden,
    // Only where it was read: a save then sends it back as the player left it.
    ...(profile.endOfNightCard === undefined ? {} : { card: profile.endOfNightCard }),
    ...(profile.calendarEmails === undefined ? {} : { emails: profile.calendarEmails }),
  };
}
