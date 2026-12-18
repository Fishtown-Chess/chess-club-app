// The people the demo can be looked at as (see demo.ts). Made up, like everything else in the demo.
import type { Role } from "../auth/roles";
import type { Profile } from "../profile/profile";

/**
 * Who the demo can be looked at as. "new" is someone who just signed in by email for the first
 * time; "google" is someone who just signed up with Google and arrived with a name from it.
 */
export type DemoPerson = "new" | "google" | "player" | "organizer" | "admin";

export interface Person {
  id: string;
  email: string;
  roles: Role[];
  profile: Profile;
  /** Whether this person has been through the profile screen before the demo starts. */
  confirmed: boolean;
}

// The same made-up people as supabase/seed.sql, plus one newcomer on the database's made-up name.
export const PEOPLE: Record<DemoPerson, Person> = {
  new: {
    id: "0c875af8-0000-4000-8000-000000000001",
    email: "new.player@example.com",
    roles: ["player"],
    profile: { displayName: "Player 0c875af8", rating: null, ratingSource: null, ratingHidden: false },
    confirmed: false,
  },
  // Not in the seed: a first sign-up with Google, which brings a name with it.
  google: {
    id: "600971e0-0000-4000-8000-000000000002",
    email: "gina.okafor@example.com",
    roles: ["player"],
    profile: { displayName: "Gina Okafor", rating: null, ratingSource: null, ratingHidden: false },
    confirmed: false,
  },
  player: {
    id: "a0000000-0000-4000-8000-000000000020",
    email: "ellie.park@example.com",
    roles: ["player"],
    // Ellie hides her rating: she sees it on her profile, organizers see it on
    // the check-in list, and nobody sees it beside her name.
    profile: { displayName: "Ellie Park", rating: 1180, ratingSource: "lichess_rapid", ratingHidden: true },
    confirmed: true,
  },
  organizer: {
    id: "a0000000-0000-4000-8000-000000000002",
    email: "priya.raman@example.com",
    roles: ["organizer"],
    profile: { displayName: "Priya Raman", rating: 1640, ratingSource: "uscf", ratingHidden: false },
    confirmed: true,
  },
  admin: {
    id: "a0000000-0000-4000-8000-000000000001",
    email: "marcus.bell@example.com",
    roles: ["admin"],
    profile: { displayName: "Marcus Bell", rating: 1810, ratingSource: "chesscom_rapid", ratingHidden: false },
    confirmed: true,
  },
};

/** Every persona, in the order above. */
export const PERSONAS: readonly Person[] = Object.values(PEOPLE);

/** The persona with this user id, if the id is one of theirs. */
export const personById = (id: string): Person | undefined => PERSONAS.find((person) => person.id === id);
