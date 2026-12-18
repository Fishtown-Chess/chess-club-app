// The demo's leagues: the club's own, which every night of the demo is in, and a
// kids' league with one season and no nights yet, so the league picker and the league field show.
// By the same rules as the database: members read them, admins add them, a league's own organizers
// and the admins change it, only an organizer or admin can be listed as running
// one, and no two leagues share a name. The demo's organizer, Priya Raman, runs both leagues.
import { club } from "@club/demo/club";
import type { EventStore } from "../events/events";
import { sameName } from "../profile/profile";
import { seasonsOf, type League, type LeagueStore } from "../leagues/leagues";
import { DEMO_KIDS_LEAGUE_ID, DEMO_LEAGUE_ID, demoPastNights } from "./demo-night";
import { demoRoleOf, everyone } from "./people";
import type { DemoStore } from "./store";
import type { DemoTonight } from "./tonight";

const seedId = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** The demo's two leagues as they start, with who runs each: Priya Raman and Jamal Carter, the seed's organizers. */
const STARTING: readonly (League & { organizers: string[] })[] = [
  {
    id: DEMO_LEAGUE_ID,
    name: club.league.name,
    slug: club.league.slug,
    place: club.place,
    description: "The weekly night. Five rounds of ten minutes, paired fresh each week, and a season table that adds them up.",
    organizers: [seedId(2), seedId(7)],
  },
  {
    id: DEMO_KIDS_LEAGUE_ID,
    name: "Saturday kids' league",
    slug: "saturday-kids-league",
    place: club.place,
    description: "Saturday mornings, for players under 16 and the grown-ups who bring them. Its first season starts soon.",
    organizers: [seedId(2)],
  },
];

/** A slug from a name, as league_slug() makes one, numbered when taken. */
function slugFor(name: string, taken: readonly string[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80)
      .replace(/-+$/, "") || "league";
  let slug = base;
  for (let n = 2; taken.includes(slug); n++) slug = `${base.slice(0, 76)}-${n}`;
  return slug;
}

export function demoLeagues(store: DemoStore, tonight: Pick<DemoTonight, "tonightNow">, events: Pick<EventStore, "loadSeasons">): LeagueStore {
  const { pause, delayMs, nameOf } = store;

  /** Every league as it stands: the two the demo starts with, as an organizer changed them, then the ones made here. */
  function leaguesNow() {
    const { leagueEdits, madeLeagues } = store.state;
    return [...STARTING.map((league) => ({ ...league, ...leagueEdits[league.id] })), ...madeLeagues];
  }

  function staffOnly() {
    if (!store.viewerCanOrganize()) throw Object.assign(new Error("Only an organizer or an admin can do this."), { code: "42501" });
  }

  const isStaff = (userId: string) => demoRoleOf(store, userId) !== "player";

  /** The leagues whose list names this person, and who is staff now. */
  const leaguesRunBy = (userId: string) => leaguesNow().filter((league) => isStaff(userId) && league.organizers.includes(userId));

  /** As the database refuses: a new league is an admin's, a change its organizers' or an admin's. */
  function adminOnly() {
    if (!store.viewerIsAdmin()) throw Object.assign(new Error("Only an admin can make a league."), { code: "42501" });
  }
  function runsOnly(id: string) {
    staffOnly();
    const viewer = store.viewerId();
    if (store.viewerIsAdmin() || (viewer !== null && leaguesRunBy(viewer).some((league) => league.id === id))) return;
    throw Object.assign(new Error("Only its organizers or an admin can change a league."), { code: "42501" });
  }

  /** As the database refuses a name another league has, whatever the capitals and spaces. */
  function nameIsFree(name: string, id: string | null) {
    const taken = leaguesNow().find((league) => league.id !== id && sameName(league.name, name));
    if (taken) throw Object.assign(new Error(`There is already a league called ${taken.name}. Give this one a name of its own.`), { code: "FSN01" });
  }

  /** Who runs a league as the page shows them: by name, A to Z, and only who is staff now. */
  const organizersOf = (ids: readonly string[]) =>
    ids
      .filter(isStaff)
      .map((userId) => ({ userId, displayName: nameOf(userId) }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));

  const plain = ({ id, name, slug, place, description }: League): League => ({ id, name, slug, place, description });

  return {
    async loadLeagues() {
      await pause(delayMs / 4);
      return leaguesNow().map(plain);
    },
    async loadLeague(slug) {
      await pause(delayMs / 2);
      const league = leaguesNow().find((one) => one.slug === slug);
      if (!league) return null;
      const seasons = await events.loadSeasons();
      return { league: plain(league), organizers: organizersOf(league.organizers), seasons: seasonsOf(seasons, league) };
    },
    // Every night of the demo is the club's: the player's next night is tonight's, if they are on
    // its list, and the last they played the latest past night with them in its table.
    async loadPlayerLeagues(userId, now) {
      await pause(delayMs / 4);
      const own = tonight.tonightNow(now);
      const coming = own?.night.status === "open" && own.attendees.some((person) => person.userId === userId && (person.signedUp || person.checkedIn));
      const played = demoPastNights(now).some(({ results }) => results.some((result) => result.id === userId));
      return {
        nextNight: coming ? DEMO_LEAGUE_ID : null,
        lastPlayed: played ? DEMO_LEAGUE_ID : null,
        playedIn: coming || played ? [DEMO_LEAGUE_ID] : [],
      };
    },
    async loadStaff() {
      await pause(delayMs / 4);
      staffOnly();
      return everyone(store)
        .filter((person) => isStaff(person.userId))
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
    },
    async loadLeaguesIRun(userId) {
      await pause(delayMs / 4);
      return leaguesRunBy(userId).map((league) => league.id);
    },
    async createLeague(fields) {
      await pause(delayMs);
      adminOnly();
      nameIsFree(fields.name, null);
      const { madeLeagues } = store.state;
      const league = {
        id: `demo-made-league-${madeLeagues.length + 1}`,
        name: fields.name,
        slug: slugFor(
          fields.name,
          leaguesNow().map((one) => one.slug),
        ),
        place: fields.place,
        description: fields.description,
        organizers: fields.organizers.filter(isStaff),
      };
      store.change({ madeLeagues: [...madeLeagues, league] }, false);
      return plain(league);
    },
    async updateLeague(id, fields) {
      await pause(delayMs);
      runsOnly(id);
      nameIsFree(fields.name, id);
      const change = { name: fields.name, place: fields.place, description: fields.description, organizers: fields.organizers.filter(isStaff) };
      const { madeLeagues, leagueEdits } = store.state;
      if (STARTING.some((league) => league.id === id)) store.change({ leagueEdits: { ...leagueEdits, [id]: change } }, false);
      else if (madeLeagues.some((league) => league.id === id)) {
        store.change({ madeLeagues: madeLeagues.map((league) => (league.id === id ? { ...league, ...change } : league)) }, false);
      } else throw new Error("No such league.");
    },
  };
}
