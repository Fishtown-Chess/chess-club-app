/**
 * A night in a player's calendar: an .ics file for Apple, Outlook
 * and any calendar that opens one, a calendar feed of every night a player has a space for, and a
 * link that opens Google Calendar with the night filled in. Built from the night alone, with no
 * network, no clock but the one passed in and no club but the one passed in, so the web app (the "Add to calendar" button) and the
 * edge functions (the emails and the feed) build the same entry.
 */
import { clubDomain, type Club } from "./club.ts";
import type { EventFormat } from "./types.ts";

/** How long a night without a set number of Swiss rounds lasts in a calendar: a casual night or the Ladder. */
const NIGHT_HOURS_WITHOUT_ROUNDS = 3;

/** What a calendar entry needs of a night. */
export interface CalendarNight {
  id: string;
  name: string;
  format: EventFormat;
  /** ISO timestamps. */
  startsAt: string;
  checkinOpensAt: string;
  /** The venue's name ("The Back Room"). */
  location: string | null;
  /** The venue's street address. Null or left out for none. */
  address?: string | null;
  /** How many rounds a Swiss night has. Null for a format that does not say. */
  rounds: number | null;
  /** Minutes each, and seconds added per move. */
  timeControl: { minutes: number; increment: number };
  /**
   * How many times the night has moved or changed since it was made (`events.calendar_sequence`):
   * a calendar replaces its entry when the same UID comes with a higher number. Left out for 0.
   */
  sequence?: number;
  /** The night was called off: the entry stays, marked cancelled, so a calendar takes it down. */
  cancelled?: boolean;
}

/** Everything is shown in the club's time, wherever the phone thinks it is. */
const part = (date: Date, timeZone: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone, ...options }).format(date);

/** "7:00 PM", in the club's time zone. */
export function clockTime(iso: string, timeZone: string): string {
  return part(new Date(iso), timeZone, { hour: "numeric", minute: "2-digit" });
}

/** "Thursday, December 3, 2026", in the club's time zone, always with the year: an email is read later. */
export function longDay(iso: string, timeZone: string): string {
  return part(new Date(iso), timeZone, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

/**
 * A time control as chess writes it: minutes, a plus, and the seconds added a move. "10+0",
 * "10+5", "3+2". The form Lichess, Chess.com and FIDE events use, so players already read it.
 */
export function timeControlText({ minutes, increment }: { minutes: number; increment: number }): string {
  return `${minutes}+${increment}`;
}

/** "5 rounds of Swiss, 10+0" and its variations. */
export function describeNight(night: Pick<CalendarNight, "format" | "rounds" | "timeControl">): string {
  const speed = timeControlText(night.timeControl);
  if (night.format === "ladder") return `The Ladder, ${speed}`;
  // A casual night: one board each at the start, unrated, then whoever's free.
  // It sets no time control, so it says nothing of one. This line sits under the meetup's own
  // name, so it keeps "Casual" where the app's other words say "social".
  if (night.format === "casual") return "Casual meetup, unrated";
  if (night.rounds === null) return `Swiss, ${speed}`;
  return `${night.rounds} ${night.rounds === 1 ? "round" : "rounds"} of Swiss, ${speed}`;
}

/**
 * About how long a Swiss night's games take, in minutes: both clocks, 40 moves a side for the
 * increment, and five minutes per round to turn the room around, rounded to a quarter hour and at
 * least fifteen minutes. The organizer's form says it, and a calendar entry ends by it.
 */
export function swissNightMinutes(rounds: number, timeControl: { minutes: number; increment: number }): number {
  const perRound = 2 * (timeControl.minutes + (40 * timeControl.increment) / 60) + 5;
  return Math.max(15, Math.round((rounds * perRound) / 15) * 15);
}

/**
 * When the night ends in a calendar. A Swiss night with its rounds set ends when its games should
 * be over, by the estimate the organizer saw on the night's form (swissNightMinutes), so the
 * entry matches what the club said. A night that sets no rounds (casual, the Ladder) has no such
 * estimate and takes `NIGHT_HOURS_WITHOUT_ROUNDS`: about what a club night runs to.
 */
export function nightEnds(night: Pick<CalendarNight, "format" | "startsAt" | "rounds" | "timeControl">): Date {
  const minutes =
    night.format === "swiss" && night.rounds !== null
      ? swissNightMinutes(night.rounds, night.timeControl)
      : NIGHT_HOURS_WITHOUT_ROUNDS * 60;
  return new Date(Date.parse(night.startsAt) + minutes * 60_000);
}

/** The night's page, the link back to it from the calendar entry. */
export function nightLink(night: Pick<CalendarNight, "id">, origin: string): string {
  return `${origin.replace(/\/+$/, "")}/nights/${night.id}`;
}

/** "The Back Room, 1200 Main St": the venue and the address, whichever the night has. */
export function calendarPlace(night: Pick<CalendarNight, "location" | "address">): string {
  return [night.location?.trim(), night.address?.trim()].filter(Boolean).join(", ");
}

/** What the entry says under the title: the format, when check-in opens, and the link back. */
export function calendarDetails(night: CalendarNight, origin: string, club: Pick<Club, "timeZone">): string {
  return [`${describeNight(night)}.`, `Check-in opens at ${clockTime(night.checkinOpensAt, club.timeZone)}.`, nightLink(night, origin)].join("\n");
}

/** A time as iCalendar and Google write it in UTC: 20261204T000000Z. */
export function utcStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** A text value escaped as RFC 5545 (3.3.11) asks: backslash, semicolon, comma and line breaks. */
export function escapeText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

const encoder = new TextEncoder();

/**
 * One content line folded as RFC 5545 (3.1) asks: no line longer than 75 octets, each going on
 * with CRLF and a space. It never splits a character: the octets are UTF-8, and a name with an
 * accent or an emoji in it stays whole.
 */
export function foldLine(line: string): string {
  const lines: string[] = [];
  let current = "";
  let octets = 0;
  for (const character of line) {
    const size = encoder.encode(character).length;
    // The first line has 75 octets; each one after it starts with the space, so it has 74 more.
    const room = lines.length === 0 ? 75 : 74;
    if (octets + size > room) {
      lines.push(current);
      current = "";
      octets = 0;
    }
    current += character;
    octets += size;
  }
  lines.push(current);
  return lines.join("\r\n ");
}

/** The VEVENT lines for one night. */
function eventLines(night: CalendarNight, origin: string, now: Date, club: Club): string[] {
  const place = calendarPlace(night);
  return [
    "BEGIN:VEVENT",
    `UID:${night.id}@${clubDomain(club)}`,
    `SEQUENCE:${night.sequence ?? 0}`,
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART:${utcStamp(new Date(night.startsAt))}`,
    `DTEND:${utcStamp(nightEnds(night))}`,
    `SUMMARY:${escapeText(night.cancelled ? `Cancelled: ${night.name}` : night.name)}`,
    ...(place ? [`LOCATION:${escapeText(place)}`] : []),
    `DESCRIPTION:${escapeText(calendarDetails(night, origin, club))}`,
    `URL:${nightLink(night, origin)}`,
    `STATUS:${night.cancelled ? "CANCELLED" : "CONFIRMED"}`,
    "END:VEVENT",
  ];
}

/** A whole calendar: the header lines, then the events, folded and ending in CRLF. */
function calendarFile(header: string[], events: string[][], club: Club): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${escapeText(club.name)}//Club nights//EN`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    ...header,
    ...events.flat(),
    "END:VCALENDAR",
  ];
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

/**
 * The night as an iCalendar file with one event. Times are in UTC, which every calendar reads and
 * shows in the phone's own zone, so the file needs no time zone of its own. The UID is the night's
 * id at the club's domain, and the SEQUENCE how often it has moved, so adding the same night again,
 * after it moved, updates the entry rather than adding a second. `now` is the file's DTSTAMP.
 */
export function nightIcs(night: CalendarNight, origin: string, now: Date, club: Club): string {
  return calendarFile([], [eventLines(night, origin, now, club)], club);
}

/** How often a calendar app should look at the feed again: every few hours, which the apps that read it honour. */
export const FEED_REFRESH = "PT4H";

/**
 * A player's calendar feed: every night given, as one event each with the same UID and
 * SEQUENCE as the single file, so a night added from an email and from the feed is one entry. A
 * calendar that subscribes to it adds a night when it appears, moves it when it moves, and marks it
 * cancelled when it is called off. Nights are written soonest first.
 */
export function calendarFeed(nights: readonly CalendarNight[], origin: string, now: Date, club: Club): string {
  const sorted = [...nights].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.id.localeCompare(b.id));
  return calendarFile(
    [
      `X-WR-CALNAME:${escapeText(club.name)}`,
      `X-WR-TIMEZONE:${club.timeZone}`,
      `REFRESH-INTERVAL;VALUE=DURATION:${FEED_REFRESH}`,
      `X-PUBLISHED-TTL:${FEED_REFRESH}`,
    ],
    sorted.map((night) => eventLines(night, origin, now, club)),
    club,
  );
}

/** The downloaded file's name: the night's name in lower case, letters and digits only, then .ics. */
export function icsFileName(night: Pick<CalendarNight, "name">): string {
  const slug = night.name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug || "club-night"}.ics`;
}

/**
 * Google Calendar's page for a new event with the night filled in: the documented
 * `render?action=TEMPLATE` link, which needs no key. `ctz` shows it in the club's time zone.
 */
export function googleCalendarUrl(night: CalendarNight, origin: string, club: Pick<Club, "timeZone">): string {
  const place = calendarPlace(night);
  const params: [string, string][] = [
    ["text", night.name],
    ["dates", `${utcStamp(new Date(night.startsAt))}/${utcStamp(nightEnds(night))}`],
    ["details", calendarDetails(night, origin, club)],
    ...(place ? ([["location", place]] as [string, string][]) : []),
    ["ctz", club.timeZone],
  ];
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&${params
    // The dates keep their slash, as Google's own links write it.
    .map(([key, value]) => `${key}=${key === "dates" ? value : encodeURIComponent(value)}`)
    .join("&")}`;
}
