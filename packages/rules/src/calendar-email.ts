/**
 * The calendar emails: a confirmation when a player signs up for a night or
 * for a season, a short note when a night they are signed up for moves or is cancelled, one
 * when the waitlist moves them into a space, and, for a club that has turned it on, a reminder some
 * hours before a night starts. Each
 * is a subject, a plain-text part and an HTML part, built from the night as it stands, with
 * the links the sender passes in. Pure, so the words can be tested and the demo can show one.
 *
 * The HTML part has the app's Night look: the club's name, what happened as
 * a label over the meetup's name, the facts as a card of labelled rows, one button, and a small
 * footer. It is built the way mail apps need: tables, every style inline, no image and no font
 * that has to load. The plain-text part says the same in the same order.
 *
 * The club's voice (design/design-system/README.md): plain and short, no emojis, no em dashes, no
 * exclamation marks. Days and times are on the club's clock, with the year, since an email is read later.
 */
import {
  calendarPlace,
  clockTime,
  describeNight,
  googleCalendarUrl,
  longDay,
  nightLink,
  type CalendarNight,
} from "./calendar.ts";
import type { Club } from "./club.ts";

/** What the sender sends: the three parts of one email. */
export interface CalendarEmail {
  subject: string;
  text: string;
  html: string;
}

/** Where a player stands on a night: a space, or a place on the waitlist. */
export type SignupPlace = "in" | "waiting";

/** The links every email carries. */
export interface EmailLinks {
  /** The web app's own address, for the link back to a night. */
  app: string;
  /** The page that turns this player's calendar emails off: the web app's /unsubscribe, which asks first. */
  unsubscribe: string;
}

/** The links an email about one night carries: its .ics file, besides the two above. */
export interface NightEmailLinks extends EmailLinks {
  ics: string;
}

/** The links the season email carries: the player's calendar feed, besides the two above. */
export interface SeasonEmailLinks extends EmailLinks {
  feed: string;
}

/** A link: quiet words by default, or the email's one button. */
interface Link {
  label: string;
  href: string;
  button?: true;
}

/** One row of the facts card: "When", and when. `says` is the plain-text line when it is not "When: ...". */
interface Fact {
  fact: string;
  value: string;
  says?: string;
}

/** A card of rows, one a meetup: its day and time, then the rest. In plain text, "- day, rest". */
interface Rows {
  rows: { lead: string; rest: string }[];
}

/** One line of an email: words, a link, a fact, or a card of rows. */
type Line = string | Link | Fact | Rows;

/** What the email is about, above everything else: what happened, and to which meetup or season. */
interface Head {
  /** "You're signed up", "Cancelled": a small label. */
  status: string;
  /** The meetup's name, or the season's: the heading. */
  title: string;
  /** A change the reader did not make, so the label is in the red that asks for a look. */
  alert?: true;
}

const signOff = (club: Club): string => `${club.name}. See you at the board.`;
const WHY = "You get these emails about the meetups you sign up for.";

// The Night theme's colours, from design/design-system/tokens.json. An email cannot read a token.
const GROUND = "#141210";
const RAISED = "#1F1C19";
const TEXT = "#F2D4A6";
const MUTED = "#C9B896";
const HAIRLINE = "#3A342C";
const RED = "#CC441D";
const RED_TEXT = "#E8774F";

// The app's three faces, each with what a mail app has when the face itself is not installed.
const SANS = "Inter, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const SERIF = "'Instrument Serif', Georgia, 'Times New Roman', serif";
const MONO = "'IBM Plex Mono', ui-monospace, Menlo, Consolas, monospace";

/** The small capitals of a label: the wordmark, what happened, a fact's name. */
const LABEL = `font-family:${MONO};font-size:12px;line-height:16px;letter-spacing:0.08em;text-transform:uppercase;`;
const LINK = `color:${TEXT};text-decoration:underline;`;
/** A layout table: no borders, no gaps, and not read out as a table of data. */
const TABLE = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';

/** "Thursday, December 3, 2026, 7:00 PM". */
export function nightWhen(iso: string, timeZone: string): string {
  return `${longDay(iso, timeZone)}, ${clockTime(iso, timeZone)}`;
}

/** "Thursday, December 3": the day for a subject line, short. */
function subjectDay(iso: string, timeZone: string): string {
  return longDay(iso, timeZone).replace(/, \d{4}$/, "");
}

/** Text safe inside HTML. */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function greeting(name: string | null): string {
  const trimmed = name?.trim();
  return trimmed ? `Hi ${trimmed},` : "Hi,";
}

/** When, where and what: the facts every email about a night has. */
function nightLines(night: CalendarNight, club: Club): Fact[] {
  const place = calendarPlace(night);
  const opens = clockTime(night.checkinOpensAt, club.timeZone);
  return [
    { fact: "When", value: `${nightWhen(night.startsAt, club.timeZone)} (${club.timeZoneName} time)` },
    ...(place ? [{ fact: "Where", value: place }] : []),
    { fact: "Format", value: describeNight(night) },
    { fact: "Check-in", value: `Opens at ${opens}`, says: `Check-in opens at ${opens}.` },
  ];
}

function calendarLinks(night: CalendarNight, links: NightEmailLinks, club: Club): Link[] {
  return [
    { label: "Add to calendar", href: links.ics, button: true },
    { label: "Add to Google Calendar", href: googleCalendarUrl(night, links.app, club) },
    { label: "The meetup in the app", href: nightLink(night, links.app) },
  ];
}

/** The club's address with one slash at its end: the link back to the app. */
function appHome(app: string): string {
  return app.replace(/\/+$/, "") + "/";
}

/** One line as plain text. */
function lineText(line: Line): string {
  if (typeof line === "string") return line;
  if ("rows" in line) return line.rows.map((row) => `- ${row.lead}, ${row.rest}`).join("\n");
  if ("fact" in line) return line.says ?? `${line.fact}: ${line.value}`;
  return `${line.label}: ${line.href}`;
}

const anchor = (link: Link, style: string) => `<a href="${escapeHtml(link.href)}" style="${style}">${escapeHtml(link.label)}</a>`;

/** A raised card: a table with a hairline round it, holding the rows it is given. */
function card(rows: string[], gap: number): string {
  return (
    `<table ${TABLE} width="100%" style="margin:0 0 ${gap}px;border:1px solid ${HAIRLINE};border-radius:12px;background-color:${RAISED};border-collapse:separate;">` +
    rows.join("") +
    "</table>"
  );
}

/** A rule over every row of a card but its first. */
const ruled = (at: number) => (at === 0 ? "" : `border-top:1px solid ${HAIRLINE};`);

/**
 * One paragraph as HTML: its words, then its facts as a card, its rows as a card, its button, and
 * its quiet links on one line. The parts sit 12px apart and the paragraph ends with 24px.
 */
function paragraphHtml(lines: Line[]): string {
  const words = lines.filter((line): line is string => typeof line === "string");
  const facts = lines.filter((line): line is Fact => typeof line !== "string" && "fact" in line);
  const rows = lines.filter((line): line is Rows => typeof line !== "string" && "rows" in line).flatMap((line) => line.rows);
  const links = lines.filter((line): line is Link => typeof line !== "string" && "href" in line);
  const buttons = links.filter((link) => link.button);
  const quiet = links.filter((link) => !link.button);

  const parts: ((gap: number) => string)[] = [];
  if (words.length) parts.push((gap) => `<p style="margin:0 0 ${gap}px;">${words.map(escapeHtml).join("<br>")}</p>`);
  if (facts.length) {
    parts.push((gap) =>
      card(
        facts.map(
          (fact, at) =>
            `<tr><td width="96" valign="top" style="padding:14px 0 14px 16px;${ruled(at)}${LABEL}line-height:24px;color:${MUTED};">${escapeHtml(fact.fact)}</td>` +
            `<td valign="top" style="padding:14px 16px 14px 12px;${ruled(at)}font-family:${SANS};font-size:16px;line-height:24px;color:${TEXT};">${escapeHtml(fact.value)}</td></tr>`,
        ),
        gap,
      ),
    );
  }
  if (rows.length) {
    parts.push((gap) =>
      card(
        rows.map(
          (row, at) =>
            `<tr><td style="padding:12px 16px;${ruled(at)}font-family:${SANS};font-size:16px;line-height:24px;color:${TEXT};">` +
            `<span style="font-size:14px;color:${MUTED};">${escapeHtml(row.lead)}</span><br>${escapeHtml(row.rest)}</td></tr>`,
        ),
        gap,
      ),
    );
  }
  for (const button of buttons) {
    parts.push(
      (gap) =>
        `<table ${TABLE} style="margin:0 0 ${gap}px;"><tr><td bgcolor="${TEXT}" style="border-radius:8px;background-color:${TEXT};">` +
        anchor(button, `display:inline-block;padding:12px 24px;font-family:${SANS};font-size:16px;line-height:24px;font-weight:600;color:${GROUND};text-decoration:none;`) +
        "</td></tr></table>",
    );
  }
  if (quiet.length) {
    parts.push(
      (gap) =>
        `<p style="margin:0 0 ${gap}px;font-size:14px;">${quiet.map((link) => anchor(link, LINK)).join(`<span style="color:${MUTED};"> &nbsp;·&nbsp; </span>`)}</p>`,
    );
  }
  return parts.map((part, at) => part(at === parts.length - 1 ? 24 : 12)).join("\n");
}

/** The whole HTML part: the frame, the head, the paragraphs and the footer. */
function page(subject: string, head: Head, hello: string, preview: string, paragraphs: Line[][], links: EmailLinks, club: Club): string {
  const body = `font-family:${SANS};font-size:16px;line-height:24px;color:${TEXT};`;
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    // The email is dark already: a mail app in its dark mode leaves it alone.
    '<meta name="color-scheme" content="dark">',
    '<meta name="supported-color-schemes" content="dark">',
    `<title>${escapeHtml(subject)}</title>`,
    "</head>",
    `<body style="margin:0;padding:0;background-color:${GROUND};">`,
    // What an inbox shows beside the subject: the first sentence, not the club's name again.
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${GROUND};">${escapeHtml(preview)}</div>`,
    `<table ${TABLE} width="100%" bgcolor="${GROUND}" style="background-color:${GROUND};"><tr><td align="center" style="padding:32px 16px;">`,
    `<table ${TABLE} width="100%" style="max-width:520px;"><tr><td align="left" style="${body}">`,
    // The red of the clock, as a short bar, then the club's name.
    `<table ${TABLE}><tr><td width="32" height="3" bgcolor="${RED}" style="font-size:0;line-height:0;background-color:${RED};">&nbsp;</td></tr></table>`,
    `<p style="margin:12px 0 32px;${LABEL}color:${MUTED};">${escapeHtml(club.name)}</p>`,
    `<p style="margin:0 0 4px;${LABEL}color:${head.alert ? RED_TEXT : MUTED};">${escapeHtml(head.status)}</p>`,
    `<h1 style="margin:0 0 24px;font-family:${SERIF};font-size:36px;line-height:40px;font-weight:400;color:${TEXT};">${escapeHtml(head.title)}</h1>`,
    `<p style="margin:0 0 12px;">${escapeHtml(hello)}</p>`,
    ...paragraphs.map(paragraphHtml),
    `<table ${TABLE} width="100%"><tr><td style="padding:16px 0 0;border-top:1px solid ${HAIRLINE};font-family:${SANS};font-size:13px;line-height:20px;color:${MUTED};">`,
    `<p style="margin:0 0 8px;">${escapeHtml(signOff(club))}</p>`,
    `<p style="margin:0;">${WHY} ${anchor({ label: "Stop calendar emails", href: links.unsubscribe }, `color:${MUTED};text-decoration:underline;`)}</p>`,
    "</td></tr></table>",
    "</td></tr></table>",
    "</td></tr></table>",
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

/**
 * The email from its head and its paragraphs: each paragraph a list of lines, the first of them
 * the email's opening words. The greeting goes before them and the footer after.
 */
function compose(subject: string, head: Head, name: string | null, paragraphs: Line[][], links: EmailLinks, club: Club): CalendarEmail {
  const hello = greeting(name);
  const all: Line[][] = [[hello], ...paragraphs, [signOff(club)], [WHY, { label: "Stop calendar emails", href: links.unsubscribe }]];
  const text = all.map((lines) => lines.map(lineText).join("\n")).join("\n\n");
  const opening = paragraphs[0]!.filter((line): line is string => typeof line === "string").join(" ");
  return {
    subject,
    text: `${text}\n`,
    html: page(subject, head, hello, opening, paragraphs, links, club),
  };
}

/** The confirmation of a sign-up for one night: a space, or a place on the waitlist. */
export function signupEmail(input: { name: string | null; night: CalendarNight; place: SignupPlace; links: NightEmailLinks; club: Club }): CalendarEmail {
  const { night, place, links, club } = input;
  const waiting = place === "waiting";
  const subject = `${waiting ? "You're on the waitlist" : "You're signed up"}: ${night.name}, ${subjectDay(night.startsAt, club.timeZone)}`;
  const opening = waiting
    ? [
        `You're on the waitlist for ${night.name}. The meetup is full for now. If a space opens before the start, it goes to the first person waiting, and the app will say so.`,
      ]
    : [`You're signed up for ${night.name}.`];
  const leaving = waiting
    ? "Changed your mind? Take yourself off the waitlist in the app."
    : "Can't make it after all? Take yourself off in the app, so your space goes to someone else.";
  const head = { status: waiting ? "You're on the waitlist" : "You're signed up", title: night.name };
  return compose(subject, head, input.name, [opening, nightLines(night, club), calendarLinks(night, links, club), [leaving]], links, club);
}

/**
 * The waitlist moved the player into a space: by itself, when someone ahead
 * dropped out or the limit went up, or by an organizer. It carries what a confirmation does, since
 * the night goes in a calendar once there is a space for the player.
 */
export function movedInEmail(input: { name: string | null; night: CalendarNight; links: NightEmailLinks; club: Club }): CalendarEmail {
  const { night, links, club } = input;
  const subject = `You're in: ${night.name}, ${subjectDay(night.startsAt, club.timeZone)}`;
  return compose(
    subject,
    { status: "You're in", title: night.name },
    input.name,
    [
      [`A space opened up on ${night.name}, and it's yours. You're off the waitlist and signed up.`],
      nightLines(night, club),
      calendarLinks(night, links, club),
      ["Can't make it after all? Take yourself off in the app, so your space goes to someone else."],
    ],
    links,
    club,
  );
}

/** How many days on the club's calendar lie between two moments: 0 the same day, 1 the next. */
function daysUntil(iso: string, from: string, timeZone: string): number {
  const day = (moment: string) => {
    const [year, month, date] = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
      .format(new Date(moment))
      .split("-")
      .map(Number);
    return Date.UTC(year!, month! - 1, date);
  };
  return Math.round((day(iso) - day(from)) / 86_400_000);
}

/**
 * The reminder a club can turn on: sent some hours before a night to each player with a space on
 * it. It is the confirmation over again, with the same facts, calendar links and way out, under a
 * line that says how soon the night is. `now` is when it is sent, since "today" depends on it: a
 * club that reminds a day ahead says "tomorrow", and one that reminds further ahead names the day.
 */
export function reminderEmail(input: { name: string | null; night: CalendarNight; links: NightEmailLinks; club: Club; now: string }): CalendarEmail {
  const { night, links, club } = input;
  const at = clockTime(night.startsAt, club.timeZone);
  const days = daysUntil(night.startsAt, input.now, club.timeZone);
  const soon = days === 0 ? "today" : days === 1 ? "tomorrow" : null;
  const status = soon === "today" ? "Today" : soon === "tomorrow" ? "Tomorrow" : "Coming up";
  const subject = soon ? `${status} at ${at}: ${night.name}` : `${status}: ${night.name}, ${subjectDay(night.startsAt, club.timeZone)}`;
  const when = soon ? `${soon} at ${at}` : `on ${subjectDay(night.startsAt, club.timeZone)} at ${at}`;
  return compose(
    subject,
    { status, title: night.name },
    input.name,
    [
      [`${night.name} is ${when}. You're signed up.`],
      nightLines(night, club),
      calendarLinks(night, links, club),
      ["Can't make it after all? Take yourself off in the app, so your space goes to someone else."],
    ],
    links,
    club,
  );
}

/** A night the player is signed up for has a new time or place. `was` is how it stood before. */
export function movedEmail(input: {
  name: string | null;
  night: CalendarNight;
  was: Pick<CalendarNight, "startsAt" | "location" | "address">;
  place: SignupPlace;
  links: NightEmailLinks;
  club: Club;
}): CalendarEmail {
  const { night, was, links, club } = input;
  const timeMoved = Date.parse(was.startsAt) !== Date.parse(night.startsAt);
  const placeMoved = calendarPlace(was) !== calendarPlace(night);
  const what = timeMoved && placeMoved ? "a new time and place" : timeMoved ? "a new time" : "a new place";
  const subject = `Changed: ${night.name} has ${what}`;
  const before = [nightWhen(was.startsAt, club.timeZone), calendarPlace(was)].filter(Boolean).join(", ");
  const still =
    input.place === "waiting"
      ? "You're still on the waitlist. If the new time doesn't work, take yourself off in the app."
      : "You're still signed up. If the new time doesn't work, take yourself off in the app, so your space goes to someone else.";
  return compose(
    subject,
    { status: "Changed", title: night.name, alert: true },
    input.name,
    [
      [`${night.name} has ${what}. It was ${before}. Here it is now:`],
      nightLines(night, club),
      [still],
      ["If you added it to your calendar, add it again and the entry moves:", ...calendarLinks(night, links, club)],
    ],
    links,
    club,
  );
}

/** A night the player was signed up for is called off. */
export function cancelledEmail(input: { name: string | null; night: CalendarNight; links: NightEmailLinks; club: Club }): CalendarEmail {
  const { night, links, club } = input;
  const subject = `Cancelled: ${night.name}, ${subjectDay(night.startsAt, club.timeZone)}`;
  return compose(
    subject,
    { status: "Cancelled", title: night.name, alert: true },
    input.name,
    [
      [`${night.name} on ${nightWhen(night.startsAt, club.timeZone)} is cancelled. Sorry for the change.`],
      [
        "If it's in your calendar, open this file and the entry is marked cancelled, or delete it:",
        { label: "Cancelled meetup for your calendar", href: links.ics, button: true },
      ],
      ["The next meetups are in the app:", { label: club.name, href: appHome(links.app) }],
    ],
    links,
    club,
  );
}

/**
 * The confirmation of a season sign-up: one email, whatever the number of nights, with each night
 * the player is now signed up for and the calendar feed that keeps them in their calendar.
 */
export function seasonEmail(input: {
  name: string | null;
  season: { name: string };
  nights: readonly { night: CalendarNight; place: SignupPlace }[];
  links: SeasonEmailLinks;
  club: Club;
}): CalendarEmail {
  const { season, links, club } = input;
  const nights = [...input.nights].sort((a, b) => Date.parse(a.night.startsAt) - Date.parse(b.night.startsAt));
  const subject = `You're signed up for the season: ${season.name}`;
  const rows = nights.map(({ night, place }) => ({
    lead: nightWhen(night.startsAt, club.timeZone),
    rest: [night.name, calendarPlace(night), place === "waiting" ? "on the waitlist" : ""].filter(Boolean).join(", "),
  }));
  return compose(
    subject,
    { status: "You're signed up for the season", title: season.name },
    input.name,
    [
      [`You're signed up for every meetup of ${season.name}, and for each meetup an organizer opens in it later.`],
      nights.length
        ? ["The meetups so far:", { rows }]
        : ["No meetups are open in it yet. Each one is added for you when an organizer opens it."],
      [
        "Subscribe to your club calendar. It updates itself when a meetup is added, moved or cancelled:",
        { label: "Subscribe to the calendar", href: links.feed, button: true },
      ],
      [
        "Can't make one of them? Take yourself off that meetup in the app, and you stay signed up for the rest.",
        { label: club.name, href: appHome(links.app) },
      ],
    ],
    links,
    club,
  );
}
