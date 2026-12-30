// What the app talks to. There are three answers, decided when the page loads:
//
//   supabase  the real thing: a build that has VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
//   demo      made-up people and nothing saved, for looking at screens on a PR preview
//   none      no settings and no demo: the app loads, signed out, and says sign-in opens soon
//
// Real settings always win, so a build that can reach Supabase can never be a demo. main.tsx decides.
import type { AccountStore } from "./account/account";
import type { SessionSource, SignInMethods } from "./auth/auth";
import type { BanStore } from "./bans/bans";
import type { CalendarStore } from "./calendar/calendar";
import type { CameBackStore } from "./came-back/came-back";
import type { DemoControls } from "./demo/demo";
import type { EventStore } from "./events/events";
import type { FeedbackStore } from "./feedback/feedback";
import type { LeagueStore } from "./leagues/leagues";
import type { ClubFunctions } from "./functions/functions";
import type { OrganizerStore } from "./organize/organize";
import type { PeopleStore } from "./people/people";
import type { ProfileStore } from "./profile/profile";
import type { RosterStore } from "./roster/roster";

export interface Backend {
  source: SessionSource;
  signIn: SignInMethods | null;
  profiles: ProfileStore | null;
  events: EventStore | null;
  /** The edge functions organizers' screens call. */
  functions: ClubFunctions | null;
  /** What organizers write: seasons, nights, results. */
  organize: OrganizerStore | null;
  /** Everyone's role, which admins change under /admin/people. */
  people: PeopleStore | null;
  /** What players say about a night, and the club's note back. */
  feedback: FeedbackStore | null;
  /** Who was new each night and who came back, for organizers. */
  cameBack: CameBackStore | null;
  /** Bans, which admins set and lift, and the concerns organizers flag. */
  bans: BanStore | null;
  /** The player's calendar feed, and the calendar emails' unsubscribe page. */
  calendar: CalendarStore | null;
  /** The leagues, their pages, and the organizer's league form. */
  leagues: LeagueStore | null;
  /** Everyone in the club, by name. */
  roster: RosterStore | null;
  /** The player's own request to have their account deleted, and keeping it after all. */
  account: AccountStore | null;
  /** Set only in a demo: what the demo bar uses to switch who is signed in. */
  demo: DemoControls | null;
}
