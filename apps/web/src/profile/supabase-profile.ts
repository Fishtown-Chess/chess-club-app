// Profiles in Supabase, behind the ProfileStore seam. Row-level security lets a
// signed-in player read every profile and change only their own, and read every club rating, which
// only the database writes, but one another player hid.
import { isProvisional } from "@fscc/rules";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { CARD_PAGE_SIZE, isPlayerId, recordOf, seasonPlace, type CardGame, type PlayerCard } from "./card";
import { dayRange, HISTORY_PAGE_SIZE, type HistoryGame } from "./history";
import { nightPoints } from "./trend";
import { TermsChangedError } from "../terms/terms";
import { NameTakenError, RECENT_GAMES, type LoadedProfile, type ProfileStore } from "./profile";

type HistoryColumns = Database["public"]["Functions"]["my_game_history"]["Returns"][number];
/**
 * A row of my_game_history(). The generated types call every column of a function's table not
 * null; these are null for a night in no season, for the bye, and for a game that moved no rating.
 */
type HistoryRow = Omit<HistoryColumns, "season_id" | "season_name" | "opponent_id" | "opponent_name" | "rating_before" | "rating_after"> & {
  season_id: string | null;
  season_name: string | null;
  opponent_id: string | null;
  opponent_name: string | null;
  rating_before: number | null;
  rating_after: number | null;
};

type CardColumns = Database["public"]["Functions"]["player_game_history"]["Returns"][number];
/** A row of player_game_history(): as a row of my_game_history(), and the opponent's rating and the night's table may be null too. */
type CardRow = Omit<
  CardColumns,
  "season_id" | "season_name" | "opponent_id" | "opponent_name" | "rating_before" | "rating_after" | "opponent_rating_before" | "night_place" | "night_points"
> & {
  season_id: string | null;
  season_name: string | null;
  opponent_id: string | null;
  opponent_name: string | null;
  rating_before: number | null;
  rating_after: number | null;
  opponent_rating_before: number | null;
  night_place: number | null;
  night_points: number | null;
};

/** A game of a player's, as the profile's list and the card both read it, from their side of the board. */
function historyGame(row: HistoryRow | CardRow): HistoryGame {
  return {
    gameId: row.game_id,
    night: { id: row.event_id, name: row.event_name, startsAt: row.starts_at },
    season: row.season_id === null ? null : { id: row.season_id, name: row.season_name ?? "" },
    round: row.round,
    colour: row.colour === "white" ? "white" : "black",
    opponent: row.opponent_id === null ? null : { userId: row.opponent_id, displayName: row.opponent_name ?? "A player" },
    result: row.result,
    kind: row.kind,
    rating: row.rating_before === null || row.rating_after === null ? null : { before: row.rating_before, after: row.rating_after },
  };
}

/**
 * The section each game was in, by what the room called it, read from the games and their
 * sections as any member may read them. The history functions don't carry it; a
 * page holds a handful of games, so this is one more read for the page.
 */
async function withSections<Game extends HistoryGame>(client: SupabaseClient<Database>, games: Game[]): Promise<Game[]> {
  if (games.length === 0) return games;
  const read = await client
    .from("games")
    .select("id, event_sections(label)")
    .in(
      "id",
      games.map((game) => game.gameId),
    )
    .not("section_id", "is", null);
  if (read.error) throw read.error;
  const labelOf = new Map(read.data.flatMap((row) => (row.event_sections?.label ? [[row.id, row.event_sections.label] as const] : [])));
  return games.map((game) => {
    const label = labelOf.get(game.gameId);
    return label === undefined ? game : { ...game, section: label };
  });
}

/**
 * The database's answer to an agreement that is not to the version it asks for now (FST01).
 */
const termsChanged = (error: { code?: string }) => error.code === "FST01";

export function supabaseProfiles(client: SupabaseClient<Database>): ProfileStore {
  return {
    async load(userId) {
      // The outside rating is not a column the API reads: a new player's club rating is
      // it, so outside_rating() gives it to the player, staff, and anyone when it is not hidden.
      const [profile, outside] = await Promise.all([
        client.from("profiles").select("display_name, confirmed_at, rating_hidden, end_of_night_card, calendar_emails").eq("id", userId).single(),
        client.rpc("outside_rating", { p_player: userId }),
      ]);
      if (profile.error) throw profile.error;
      if (outside.error) throw outside.error;
      const given = outside.data[0] ?? null;
      return {
        displayName: profile.data.display_name,
        rating: given?.rating ?? null,
        ratingSource: given?.source ?? null,
        ratingHidden: profile.data.rating_hidden,
        endOfNightCard: profile.data.end_of_night_card,
        calendarEmails: profile.data.calendar_emails,
        confirmed: Boolean(profile.data.confirmed_at),
      } satisfies LoadedProfile;
    },

    async save(userId, profile, agreedTo) {
      // Another member on the same name is the database's to find: it
      // tells names apart by name_key(), capitals, spaces and what draws nothing aside, which no
      // filter here can match, and it refuses the whole write, so nothing is saved. A look of our
      // own first, by ilike, missed "Priya Raman " and still stopped a member already sharing a
      // name from saving their own profile, which the database lets them do.
      const { data, error } = await client
        .from("profiles")
        .update({
          display_name: profile.displayName,
          // Left out once the player has a rated game: it no longer counts, and the database
          // refuses a player's own change to it then.
          ...("rating" in profile ? { external_rating: profile.rating, external_rating_source: profile.ratingSource } : {}),
          // Only the player can set it: the database refuses anyone else.
          rating_hidden: profile.ratingHidden,
          // The same for the end-of-night card, when the save carries it.
          ...(profile.endOfNightCard === undefined ? {} : { end_of_night_card: profile.endOfNightCard }),
          // And the calendar emails: the player's alone to change.
          ...(profile.calendarEmails === undefined ? {} : { calendar_emails: profile.calendarEmails }),
          // In the same write: a first save that does not agree is refused.
          ...(agreedTo === undefined ? {} : { terms_version: agreedTo }),
        })
        .eq("id", userId)
        .select("id");
      // 23505 is the database finding another member on the name; FST01 is
      // an agreement to a version of the rules and terms it does not ask for now.
      if (error) throw error.code === "23505" ? new NameTakenError() : termsChanged(error) ? new TermsChangedError() : error;
      // An update the policies do not allow is not an error: it just changes no rows.
      if (data.length !== 1) throw new Error("The profile was not saved: no row was changed");
    },

    // The time is the database's, never sent from here.
    async agree(userId, version) {
      const { data, error } = await client.from("profiles").update({ terms_version: version }).eq("id", userId).select("id");
      if (error) throw termsChanged(error) ? new TermsChangedError() : error;
      if (data.length !== 1) throw new Error("The agreement was not saved: no row was changed");
    },

    // Its own table, which only the player and organizers can read. One row per player:
    // an answer already there is the one that stands, so a second is not a failure.
    async saveHeard(userId, source) {
      const { error } = await client.from("how_they_heard").insert({ user_id: userId, source });
      if (error && error.code !== "23505") throw error;
    },

    // The rating as the database keeps it: after a correction it is replayed there. Nothing is
    // added up here. With it, the last rated games' numbers: rating_history's ids run in the
    // order the database worked the ratings out, a replay's included, so the newest by id are the
    // last games and each one's rating before is the rating after the one before.
    // The deviation, for "provisional", is one of the exact numbers only the player and staff read,
    // through exact_rating(): the column itself is not readable through the API.
    async loadRating(userId) {
      const [rating, exact, history] = await Promise.all([
        client.from("ratings").select("rating, games_played").eq("user_id", userId).maybeSingle(),
        client.rpc("exact_rating", { p_player: userId }),
        client
          .from("rating_history")
          .select("rating_before, rating_after, games(rounds(event_id, events(starts_at)))")
          .eq("user_id", userId)
          .order("id", { ascending: false })
          .limit(RECENT_GAMES),
      ]);
      if (rating.error) throw rating.error;
      if (exact.error) throw exact.error;
      if (history.error) throw history.error;
      return {
        rating: rating.data?.rating ?? null,
        gamesPlayed: rating.data?.games_played ?? 0,
        // No row yet means no games yet: as unsure as a rating can be.
        provisional: isProvisional(exact.data[0]?.deviation ?? Infinity),
        recent: history.data
          .map((row) => ({
            before: row.rating_before,
            after: row.rating_after,
            night: { id: row.games.rounds.event_id, startsAt: row.games.rounds.events.starts_at },
          }))
          .reverse(),
      };
    },

    // One page of the player's own games. The database does the work: my_game_history()
    // finds the caller's final games, narrows them, orders them by night, round and board, cuts
    // the page and counts the rest, in one statement. The order is of the games themselves, which a
    // replay of the ratings never touches, so the pages hold still; each game's rating change is
    // rating_history's as it stands. It answers for whoever is signed in, so no
    // player is named here.
    async loadHistory(query) {
      const days = dayRange(query.from, query.to);
      const [page, seasons] = await Promise.all([
        client.rpc("my_game_history", {
          // Left out, not null, when there is nothing to narrow by: the function's own defaults.
          ...(query.season === null ? {} : { p_season: query.season }),
          ...(days.from === null ? {} : { p_from: days.from }),
          ...(days.before === null ? {} : { p_before: days.before }),
          p_limit: HISTORY_PAGE_SIZE,
          p_offset: (query.page - 1) * HISTORY_PAGE_SIZE,
        }),
        client.from("seasons").select("id, name").order("starts_on", { ascending: false }),
      ]);
      if (page.error) throw page.error;
      if (seasons.error) throw seasons.error;
      const rows = page.data as HistoryRow[];
      const games = await withSections(client, rows.map(historyGame));
      // Every row carries the count. A page past the last one has no row to carry it.
      return { games, total: rows[0]?.total ?? 0, seasons: seasons.data };
    },

    // A player's card: a handful of reads, each one members may already make,
    // under the same policies as everywhere. A hidden rating gives another member no
    // rating row and no history: the card says "Rating hidden" for them (card.ts, shownTo). The
    // exact numbers stay the player's and staff's: provisional comes as a yes or a
    // no from rating_is_provisional(). A removed player is their placeholder and nothing more,
    // so nothing else is read for one.
    async loadCard(userId) {
      // A mangled address is nobody: the filters below are built from it, so it is never sent.
      if (!isPlayerId(userId)) return null;
      const profile = await client.from("profiles").select("id, display_name, rating_hidden, removed_at").eq("id", userId).maybeSingle();
      if (profile.error) throw profile.error;
      if (!profile.data) return null;
      const card: PlayerCard = {
        player: { userId, displayName: profile.data.display_name, removed: profile.data.removed_at !== null },
        ratingHidden: profile.data.rating_hidden,
        rating: null,
        nights: [],
        record: recordOf([]),
        seasons: [],
        gameCount: 0,
      };
      if (card.player.removed) return card;

      const [rating, provisional, history, games, standings] = await Promise.all([
        client.from("ratings").select("rating, games_played").eq("user_id", userId).maybeSingle(),
        client.rpc("rating_is_provisional", { p_player: userId }),
        // Every rated game, in the order the ratings were worked out, with its night.
        client
          .from("rating_history")
          .select("game_id, rating_before, rating_after, games(rounds(event_id, events(name, starts_at)))")
          .eq("user_id", userId)
          .order("id", { ascending: true }),
        // Every final game, for the record: who had White, and the result. No opponents' names.
        client.from("games").select("id, white_id, black_id, result").or(`white_id.eq.${userId},black_id.eq.${userId}`).eq("result_status", "final"),
        client.from("season_standings").select("season_id, points, nights_played, seasons(name, starts_on)").eq("user_id", userId),
      ]);
      if (rating.error) throw rating.error;
      if (provisional.error) throw provisional.error;
      if (history.error) throw history.error;
      if (games.error) throw games.error;
      if (standings.error) throw standings.error;

      // Everyone's points and meetups in those seasons, for the player's place in each.
      const seasonIds = standings.data.map((row) => row.season_id);
      const everyone =
        seasonIds.length > 0
          ? await client.from("season_standings").select("season_id, points, nights_played").in("season_id", seasonIds)
          : { data: [] as { season_id: string; points: number; nights_played: number }[], error: null };
      if (everyone.error) throw everyone.error;

      const changes = new Map(history.data.map((row) => [row.game_id, row.rating_after - row.rating_before]));
      const final = games.data.flatMap((game) => (game.result === null ? [] : [{ ...game, result: game.result }]));
      return {
        ...card,
        rating: rating.data ? { rating: rating.data.rating, gamesPlayed: rating.data.games_played, provisional: provisional.data === true } : null,
        nights: nightPoints(
          history.data.map((row) => ({
            night: { id: row.games.rounds.event_id, name: row.games.rounds.events.name, startsAt: row.games.rounds.events.starts_at },
            after: row.rating_after,
          })),
        ),
        record: recordOf(
          final.map((game) => ({
            colour: game.white_id === userId ? ("white" as const) : ("black" as const),
            opponent: game.white_id === userId ? game.black_id : game.white_id,
            result: game.result,
            change: changes.get(game.id) ?? null,
          })),
        ),
        seasons: standings.data
          .map((row) => ({
            season: { id: row.season_id, name: row.seasons.name, startsOn: row.seasons.starts_on },
            place: seasonPlace(
              { points: row.points, nightsPlayed: row.nights_played },
              everyone.data
                .filter((other) => other.season_id === row.season_id)
                .map((other) => ({ points: other.points, nightsPlayed: other.nights_played })),
            ),
            points: row.points,
            nightsPlayed: row.nights_played,
          }))
          .sort((a, b) => b.season.startsOn.localeCompare(a.season.startsOn)),
        gameCount: final.length,
      };
    },

    // The card's games, CARD_PAGE_SIZE at a time: player_game_history() orders and cuts them
    // as my_game_history() does, and gives each opponent's rating before the game in the same
    // request. Security invoker, so a hidden rating's changes come back empty for another member.
    async loadCardGames(userId, offset) {
      if (!isPlayerId(userId)) return { games: [], total: 0 };
      const page = await client.rpc("player_game_history", { p_player: userId, p_limit: CARD_PAGE_SIZE, p_offset: offset });
      if (page.error) throw page.error;
      const rows = page.data as CardRow[];
      return {
        games: await withSections(
          client,
          rows.map(
            (row): CardGame => ({
              ...historyGame(row),
              opponentRating: row.opponent_rating_before,
              nightResult:
                row.night_place === null || row.night_points === null ? null : { place: row.night_place, points: Number(row.night_points) },
            }),
          ),
        ),
        total: rows[0]?.total ?? 0,
      };
    },
  };
}
