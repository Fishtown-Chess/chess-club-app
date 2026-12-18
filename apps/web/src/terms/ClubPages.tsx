import { Link } from "react-router";
import { FAQ_PATH, HELP_OR_HOST_PATH, RULES_PATH, TERMS_PATH } from "./terms";

/** The pages anyone can read, signed in or not. */
const PAGES = [
  { to: FAQ_PATH, name: "Questions people ask" },
  { to: RULES_PATH, name: "How we play" },
  { to: TERMS_PATH, name: "Terms of use" },
  { to: "/privacy", name: "What we keep about you" },
] as const;

/**
 * The club's pages, at the foot of the sign-in screen, the profile, the screen that asks a player
 * to agree, and each of the pages themselves, which leave themselves out. The sign-in screen and
 * the profile add "Volunteer or host a night", the section near the end of How we play.
 */
export function ClubPages({ except, helpOrHost = false }: { except?: string; helpOrHost?: boolean }) {
  return (
    <ul className="club-pages">
      {PAGES.filter(({ to }) => to !== except).map(({ to, name }) => (
        <li key={to}>
          <Link to={to}>{name}</Link>
        </li>
      ))}
      {helpOrHost && (
        <li>
          <Link to={HELP_OR_HOST_PATH}>Volunteer or host a meetup</Link>
        </li>
      )}
    </ul>
  );
}
