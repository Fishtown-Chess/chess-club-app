/**
 * Who the club is: what the database's `club_settings` row holds and its `club_identity()`
 * answers. The rules that print a name, a time or a link take it as an argument, so nothing in
 * this package knows which club it is running for.
 */
export interface Club {
  /** The club's name, as page titles, the calendar feed and the emails print it. */
  name: string;
  /** The address people write to. */
  contactEmail: string;
  /** The IANA time zone the club's clock runs on: "America/New_York". */
  timeZone: string;
  /** What people call that clock, usually the club's city: "Rookwood", for "7:00 PM (Rookwood time)". */
  timeZoneName: string;
  /** Where the web app lives, scheme and host only: "https://example.com". */
  siteUrl: string;
}

/** The club's domain, from its site: every night's calendar entry is `<night id>@` it, so adding it again updates it. */
export function clubDomain(club: Pick<Club, "siteUrl">): string {
  return new URL(club.siteUrl).hostname;
}
