// The door code and its sheet.
//
// A club prints one code for the door, once, and it has to go on working every week. So it holds
// the front door of the production site and nothing else: no night, no round, no query, nothing
// that changes from one week to the next. Whoever opens it lands where the route guards send them:
// the home screen if they are signed in, sign-in and then the home screen if not.
//
// The address is the club's, from its theme (src/theme/theme.ts). A club that moves to a new
// address keeps the old one serving the same site, and in Supabase Auth's redirect list, for as
// long as a sheet printed with it is up.

/**
 * The words on the door sheet: the organizer's printable page (DoorSheet.tsx) and the sheet
 * scripts/door-code.ts draws for a club's folder, so the two say the same. The label above them is
 * the club's name.
 */
export const SHEET_WORDS = {
  heading: "Scan to check in.",
  first: "First time? Sign in with your email and pick the name for the pairings. Coming alone is normal.",
  type: "Or type",
  signOff: "See you at the board.",
} as const;

/** An address as a person reads and types it: no scheme, no trailing slash. */
export function shown(address: string): string {
  return address.replace(/^https:\/\//, "").replace(/\/$/, "");
}
