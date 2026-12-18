// The rules of engagement and the terms of use: their one version number,
// and whether a player has agreed to it. The words are the club's (the rules and terms pieces of the
// wording, drawn by routes/Rules.tsx and routes/Terms.tsx); the database keeps who agreed to which
// version, and when.
import { needsProfile } from "../profile/profile";
import { theWording } from "../wording/wording";

/**
 * The version of /rules and /terms, one number for the pair. The database's terms_version() says
 * the same, and terms.test.ts fails when the two differ. Raising it asks every player to agree
 * again, once (docs/runbook.md says how). A fix that changes nothing that matters, such as a
 * typo, keeps it and moves the terms' `changed` day alone.
 */
export const TERMS_VERSION = 1;

export const RULES_PATH = "/rules";
export const TERMS_PATH = "/terms";
/** How a night works, and who we are: the homepage's two pages, readable signed in or out. */
export const HOW_PATH = "/how-it-works";
export const ABOUT_PATH = "/about";
/** Questions people ask. */
export const FAQ_PATH = "/faq";
/**
 * "Want to help, or host a night?": its own section near the end of How we play, and where
 * the profile and the sign-in screen send "Volunteer or host a night". The id stays the same.
 */
export const HELP_OR_HOST_ID = "help-or-host";
export const HELP_OR_HOST_PATH = `${RULES_PATH}#${HELP_OR_HOST_ID}`;

/** The agreement, in the words of the tick box. The links are on the two pages' names, and the age is the club's. */
export const agreement = (): string =>
  `I'm ${theWording().terms.minimumAge} or older, and I agree to the rules of engagement and terms of use`;

/**
 * Whether a player has to agree to the rules and terms before anything else: they have been
 * through the profile screen, and the version they agreed to is older than this one, or they
 * signed up before there was one. A player still due their first save agrees on the profile
 * screen instead, in the same save. Unknown (the read failed, or a source that does not say) is
 * not asked: the database still refuses a first save that does not agree.
 */
export function needsAgreement(
  profile: { displayName: string; confirmed: boolean; termsVersion?: number | null },
  userId: string,
): boolean {
  if (profile.termsVersion === undefined || needsProfile(profile, userId)) return false;
  return (profile.termsVersion ?? 0) < TERMS_VERSION;
}

/**
 * The database turned the agreement down because it asks for another version now: the page was
 * opened before the version went up. Reloading brings the new words and the new number.
 */
export class TermsChangedError extends Error {
  constructor() {
    super("The rules and terms have changed since this page was opened");
    this.name = "TermsChangedError";
  }
}
