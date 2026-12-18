// The shape of the one file of the demo a club can write for itself: which club the demo is of and
// where it meets. Everything else in the demo, its players, nights and games, is the same for every club.
import type { Club } from "../club/club";

export interface DemoClub {
  /** Who the demo's club is, as the settings row tells the real app. */
  club: Club;
  /** The club's own league, which every night of the demo is in: its name, and the slug in its page's address. */
  league: { name: string; slug: string };
  /** Where the demo's leagues meet, as a league's page says it. */
  place: string;
  /** The street address of the demo's night, which the venue link looks up on a map. */
  address: string;
}
