// The demo's trophies and season awards. The demo has no database, so it is the server here: it
// ranks the season's table and works out the awards with the same rule a second time
// (packages/rules/src/season-awards.ts), and keeps only when each season was awarded. Last season,
// "Warm-up season", is the one that is over: an organizer awards it from its page, which the demo
// bar opens.
import { seasonAwards, seasonPodium, type AwardGame } from "@fscc/rules";
import { clubDate, type EventStore } from "../events/events";
import {
  AwardRefused,
  NOT_AWARDED,
  NO_HONOURS,
  type AwardKind,
  type CardSeasonRef,
  type PlayerHonours,
  type SeasonAward,
  type SeasonHonours,
  type Trophy,
  type TrophyStore,
} from "../trophies/trophies";
import { DEMO_LAST_SEASON_ID, demoLastSeasonNights, lastSeasonStanding } from "./last-season";
import type { DemoStore } from "./store";

const PLAYED: readonly string[] = ["1-0", "0-1", "1/2-1/2"];

/** Last season's rated games played to a result, each meetup's table, and each player's rating over it. */
function lastSeasonFacts(now: Date) {
  const nights = demoLastSeasonNights(now);
  const games: AwardGame[] = nights.flatMap(({ rounds }) =>
    rounds.flatMap((round) =>
      round.boards.flatMap((board) =>
        board.black !== null && PLAYED.includes(board.result ?? "") ? [{ white: board.white, black: board.black, result: board.result as AwardGame["result"] }] : [],
      ),
    ),
  );
  // Who is in each closed meetup's table: what the season's table counts as a meetup played.
  const tables = nights.map(({ results }) => results.map(({ id }) => id));
  const ratings = [...new Set(tables.flat())].flatMap((id) => {
    const standing = lastSeasonStanding(id);
    return standing ? [{ id, from: standing.from, to: standing.to }] : [];
  });
  return { games, tables, ratings };
}

export function demoTrophies(store: DemoStore, events: Pick<EventStore, "loadSeason">): TrophyStore {
  const { pause, delayMs } = store;
  // As the policies have it: a new account, and a banned one, reads no trophy but its own. The demo's
  // newcomers hold none.
  const seesMembers = () => {
    const session = store.session();
    return session !== null && !session.newHere && !session.suspended;
  };

  async function podium(seasonId: string): Promise<Trophy[]> {
    const table = await events.loadSeason(seasonId);
    if (!table) return [];
    return seasonPodium(table.standings.map((row) => ({ id: row.userId, points: row.points, meetups: row.nightsPlayed }))).map((row) => ({
      userId: row.id,
      displayName: store.nameOf(row.id),
      place: row.place,
      points: row.points,
      nightsPlayed: row.meetups,
    }));
  }

  /** The awards of a season the demo has awarded. Only last season has the games to work them out from. */
  function awards(seasonId: string, now: Date): SeasonAward[] {
    if (seasonId !== DEMO_LAST_SEASON_ID) return [];
    const facts = lastSeasonFacts(now);
    const everyone = [...new Set(facts.tables.flat())];
    const won = seasonAwards({
      ...facts,
      unnamed: new Set(everyone.filter((id) => store.banOf(id) !== null)),
      hidden: new Set(everyone.filter((id) => store.ratingHiddenOf(id))),
    });
    const named = (id: string) => ({ userId: id, displayName: store.nameOf(id) });
    return [
      ...won.ratingGain.map((row): SeasonAward => ({ award: "rating_gain", ...named(row.id), from: row.from, to: row.to, games: row.games })),
      ...won.meetups.map((row): SeasonAward => ({ award: "meetups", ...named(row.id), meetups: row.meetups })),
      ...won.games.map((row): SeasonAward => ({ award: "games", ...named(row.id), games: row.games })),
      ...won.nemesis.map((pair): SeasonAward => {
        const two = [
          { ...named(pair.one.id), wins: pair.one.wins },
          { ...named(pair.other.id), wins: pair.other.wins },
        ].sort((a, b) => a.displayName.localeCompare(b.displayName));
        return { award: "nemesis", pair: [two[0]!, two[1]!], games: pair.games };
      }),
    ];
  }

  async function honours(seasonId: string): Promise<SeasonHonours> {
    const awardedAt = store.state.awardedSeasons[seasonId];
    if (awardedAt === undefined || !seesMembers()) return NOT_AWARDED;
    return { awardedAt, trophies: await podium(seasonId), awards: awards(seasonId, new Date()) };
  }

  return {
    async loadHonours(seasonId) {
      await pause(delayMs / 2);
      return honours(seasonId);
    },

    async loadPodium(seasonId) {
      await pause(delayMs / 2);
      return seesMembers() ? podium(seasonId) : [];
    },

    // As season_awards_due(): for someone who could award the season, and nobody else.
    async loadAwardsDue(seasonId) {
      await pause(delayMs / 2);
      return store.viewerCanOrganize() && (await events.loadSeason(seasonId)) ? awards(seasonId, new Date()) : [];
    },

    // What award_season() checks, in its order.
    async award(seasonId) {
      await pause(delayMs);
      const table = await events.loadSeason(seasonId);
      if (!table || !store.viewerCanOrganize()) throw new AwardRefused("not-yours");
      if (table.season.format === "ladder") throw new AwardRefused("not-swiss");
      if (clubDate(new Date()) < table.season.endsOn) throw new AwardRefused("not-over");
      if (table.openNights.length > 0) throw new AwardRefused("meetup-not-closed");
      if (store.state.awardedSeasons[seasonId] !== undefined) throw new AwardRefused("already");
      if ((await podium(seasonId)).length === 0) throw new AwardRefused("nobody");
      store.change({ awardedSeasons: { ...store.state.awardedSeasons, [seasonId]: new Date().toISOString() } }, false);
    },

    async loadPlayerHonours(userId): Promise<PlayerHonours> {
      await pause(delayMs / 2);
      if (!seesMembers() && store.viewerId() !== userId) return NO_HONOURS;
      const mine: PlayerHonours = { trophies: [], awards: [] };
      for (const seasonId of Object.keys(store.state.awardedSeasons)) {
        const table = await events.loadSeason(seasonId);
        if (!table) continue;
        const season: CardSeasonRef = { id: table.season.id, name: table.season.name, startsOn: table.season.startsOn, endsOn: table.season.endsOn };
        for (const trophy of await podium(seasonId)) if (trophy.userId === userId) mine.trophies.push({ season, place: trophy.place });
        const kinds = new Set<AwardKind>();
        for (const award of awards(seasonId, new Date())) {
          const theirs = award.award === "nemesis" ? award.pair.some((player) => player.userId === userId) : award.userId === userId;
          if (theirs) kinds.add(award.award);
        }
        for (const award of kinds) mine.awards.push({ season, award });
      }
      const newestFirst = (a: { season: CardSeasonRef }, b: { season: CardSeasonRef }) => b.season.startsOn.localeCompare(a.season.startsOn);
      return { trophies: mine.trophies.sort(newestFirst), awards: mine.awards.sort(newestFirst) };
    },

    async loadLatestAwarded() {
      await pause(delayMs / 2);
      if (!seesMembers()) return null;
      const [latest] = Object.entries(store.state.awardedSeasons).sort((a, b) => (b[1] ?? "").localeCompare(a[1] ?? ""));
      if (!latest?.[1]) return null;
      const table = await events.loadSeason(latest[0]);
      return table ? { seasonId: latest[0], name: table.season.name, awardedAt: latest[1] } : null;
    },
  };
}
