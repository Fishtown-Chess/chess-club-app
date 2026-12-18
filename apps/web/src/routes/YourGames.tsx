// The player's games on a page of their own: /me/games. On a phone the
// profile had them under its form, twenty rows and three filters deep, which made the profile four
// screens long; there the profile now has one row that leads here. A laptop's profile still has
// them beside the rating, and this page works at that width too. The list, its filters in
// the address and its pages are GameHistory's, unchanged.
import { Link } from "react-router";
import type { ProfileStore } from "../profile/profile";
import { GameHistory } from "./GameHistory";

/** Where the player's games are, on their own page. */
export const YOUR_GAMES_PATH = "/me/games";

interface Props {
  /** Null only in a build with no backend, where nobody can be signed in. */
  profiles: ProfileStore | null;
  /** The time, for the tests. */
  now?: () => Date;
}

const realNow = () => new Date();

/** Use inside RequireSession. */
export function YourGames({ profiles, now = realNow }: Props) {
  if (!profiles) return null;
  return (
    <section className="tonight panel wide games-page">
      <p className="back-link">
        <Link to="/me">Your profile</Link>
      </p>
      <h1>Your games</h1>
      <GameHistory profiles={profiles} now={now} className="goes-wide" />
    </section>
  );
}
