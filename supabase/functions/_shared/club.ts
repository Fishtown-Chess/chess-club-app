// Who the club is, for the functions that write its name, its clock or its addresses into an email,
// a calendar or a page. It is one row in the database, public.club_settings, which no API role reads:
// the functions read it with the service role, each time they answer, so a change there shows in the
// next email and the next feed with no deploy. The browser gets the same values, less the sender,
// from the database's club_identity().
import type { Club } from "../../../packages/rules/src/index.ts";
import type { Client } from "./auth.ts";

/** The club as the functions know it: what the browser shows, and the address its emails come from. */
export interface SendingClub extends Club {
  /** The address the club's emails are sent from, verified with the email service. */
  senderEmail: string;
}

/** The identity columns of the settings row, in the database's own names. */
export interface ClubRow {
  name: string;
  contact_email: string;
  time_zone: string;
  time_zone_name: string;
  site_url: string;
  sender_email: string;
}

const COLUMNS = "name, contact_email, time_zone, time_zone_name, site_url, sender_email";

/** The row in the names the rules package uses. */
export function toClub(row: ClubRow): SendingClub {
  return {
    name: row.name,
    contactEmail: row.contact_email,
    timeZone: row.time_zone,
    timeZoneName: row.time_zone_name,
    siteUrl: row.site_url,
    senderEmail: row.sender_email,
  };
}

/** Reads the club's identity. `admin` is a service-role client: nobody else may read the row. */
export async function readClub(admin: Client): Promise<SendingClub> {
  const { data, error } = await admin.from("club_settings").select(COLUMNS).single();
  if (error) throw error;
  return toClub(data);
}

// The characters a display name may hold bare in a From header (RFC 5322's atext, and spaces).
const PLAIN_NAME = /^[A-Za-z0-9 !#$%&'*+/=?^_`{|}~-]+$/;

/**
 * Who an email is from: the club's name, then its sending address, as a From header writes it. A
 * name with a comma, a dot or a letter outside ASCII goes in quotes, so a mail server does not read
 * it as two addresses.
 */
export function fromHeader(club: Pick<SendingClub, "name" | "senderEmail">): string {
  const name = PLAIN_NAME.test(club.name) ? club.name : `"${club.name.replace(/[\\"]/g, "\\$&")}"`;
  return `${name} <${club.senderEmail}>`;
}
