import { describe, expect, it } from "vitest";
import type { CalendarNight } from "./calendar.ts";
import type { Club } from "./club.ts";
import {
  cancelledEmail,
  escapeHtml,
  movedEmail,
  movedInEmail,
  nightWhen,
  reminderEmail,
  seasonEmail,
  signupEmail,
  type CalendarEmail,
} from "./calendar-email.ts";

const APP = "https://rookwood-chess-club.pages.dev";
const club: Club = {
  name: "Rookwood Chess Club",
  contactEmail: "hello@rookwood.example.com",
  timeZone: "America/New_York",
  timeZoneName: "Rookwood",
  siteUrl: "https://rookwood.example.com",
};
const links = {
  app: APP,
  unsubscribe: "https://example.supabase.co/functions/v1/unsubscribe?token=u-1",
  ics: "https://example.supabase.co/functions/v1/calendar?token=u-1&event=n-123",
};
// A Thursday in December: 7:00 PM in Rookwood is midnight UTC, the next day.
const night: CalendarNight = {
  id: "n-123",
  name: "Thursday Swiss",
  format: "swiss",
  startsAt: "2026-12-04T00:00:00Z",
  checkinOpensAt: "2026-12-03T23:30:00Z",
  location: "The Back Room",
  address: "1200 Main St",
  rounds: 5,
  timeControl: { minutes: 10, increment: 0 },
};

/** The club's copy rules (design/design-system/README.md): no emojis, no em dashes, no exclamation marks. */
function keepsTheVoice(email: CalendarEmail) {
  for (const part of [email.subject, email.text]) {
    expect(part).not.toMatch(/[—!]/);
    expect(part).not.toMatch(/\p{Extended_Pictographic}/u);
  }
}

/** A link in the HTML part, whatever it is styled as: the address, then the words. */
function htmlLink(href: string, label: string): RegExp {
  const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`<a href="${literal(escapeHtml(href))}" style="[^"]+">${literal(escapeHtml(label))}</a>`);
}

/** Every email ends with the sign-off and the way to stop them, in both parts. */
function endsWithTheWayOut(email: CalendarEmail) {
  expect(email.text).toContain("Rookwood Chess Club. See you at the board.");
  expect(email.text.trimEnd().endsWith(`Stop calendar emails: ${links.unsubscribe}`)).toBe(true);
  expect(email.html).toContain("Rookwood Chess Club. See you at the board.");
  expect(email.html).toMatch(htmlLink(links.unsubscribe, "Stop calendar emails"));
}

describe("the calendar emails", () => {
  it("says a day and a time in Rookwood, with the year", () => {
    expect(nightWhen(night.startsAt, club.timeZone)).toBe("Thursday, December 3, 2026, 7:00 PM");
  });

  it("escapes what goes into the HTML", () => {
    expect(escapeHtml(`<b>"Rook" & 'Bishop'</b>`)).toBe("&lt;b&gt;&quot;Rook&quot; &amp; &#39;Bishop&#39;&lt;/b&gt;");
  });

  describe("moving from the waitlist into a space", () => {
    const email = movedInEmail({ name: "Ellie Park", night, links, club });

    it("says a space opened up and is theirs, with the night as a confirmation has it", () => {
      expect(email.subject).toBe("You're in: Thursday Swiss, Thursday, December 3");
      expect(email.text).toContain("Hi Ellie Park,\n\nA space opened up on Thursday Swiss, and it's yours. You're off the waitlist and signed up.");
      expect(email.text).toContain(
        [
          "When: Thursday, December 3, 2026, 7:00 PM (Rookwood time)",
          "Where: The Back Room, 1200 Main St",
          "Format: 5 rounds of Swiss, 10+0",
          "Check-in opens at 6:30 PM.",
        ].join("\n"),
      );
      keepsTheVoice(email);
      endsWithTheWayOut(email);
    });

    it("carries both calendar buttons, the way back to the night, and how to give the space up", () => {
      expect(email.text).toContain(`Add to calendar: ${links.ics}`);
      expect(email.text).toContain("Add to Google Calendar: https://calendar.google.com/calendar/render?action=TEMPLATE&text=Thursday%20Swiss");
      expect(email.text).toContain(`The meetup in the app: ${APP}/nights/n-123`);
      expect(email.text).toContain("Can't make it after all? Take yourself off in the app, so your space goes to someone else.");
      expect(email.html).toMatch(htmlLink(links.ics, "Add to calendar"));
    });

    it("greets a player with no name plainly", () => {
      expect(movedInEmail({ name: null, night, links, club }).text.startsWith("Hi,\n\nA space opened up on Thursday Swiss")).toBe(true);
    });
  });

  describe("a reminder before a night", () => {
    // 11:00 AM in Rookwood on the day: eight hours before the start.
    const email = reminderEmail({ name: "Ellie Park", night, links, club, now: "2026-12-03T16:00:00Z" });

    it("says the night is today and when, over the night as the confirmation has it", () => {
      expect(email.subject).toBe("Today at 7:00 PM: Thursday Swiss");
      expect(email.text).toContain("Hi Ellie Park,\n\nThursday Swiss is today at 7:00 PM. You're signed up.");
      expect(email.text).toContain(
        [
          "When: Thursday, December 3, 2026, 7:00 PM (Rookwood time)",
          "Where: The Back Room, 1200 Main St",
          "Format: 5 rounds of Swiss, 10+0",
          "Check-in opens at 6:30 PM.",
        ].join("\n"),
      );
      expect(email.html).toMatch(/<p style="[^"]*color:#C9B896;">Today<\/p>/);
      keepsTheVoice(email);
      endsWithTheWayOut(email);
    });

    it("is the confirmation under another first line: the same facts, links and way to give the space up", () => {
      const confirmation = signupEmail({ name: "Ellie Park", night, place: "in", links, club });
      const after = (text: string) => text.slice(text.indexOf("When:"));
      expect(after(email.text)).toBe(after(confirmation.text));
      expect(email.html).toMatch(htmlLink(links.ics, "Add to calendar"));
      expect(email.text).toContain(`The meetup in the app: ${APP}/nights/n-123`);
    });

    it("goes by the club's day, not the server's: an evening start is still today after midnight UTC", () => {
      // 6:30 PM in Rookwood on the day is 11:30 PM UTC; the start is midnight UTC, the next day there.
      expect(reminderEmail({ name: null, night, links, club, now: "2026-12-03T23:30:00Z" }).subject).toBe("Today at 7:00 PM: Thursday Swiss");
    });

    it("says tomorrow for a club that reminds a day ahead", () => {
      const ahead = reminderEmail({ name: null, night, links, club, now: "2026-12-03T00:00:00Z" });
      expect(ahead.subject).toBe("Tomorrow at 7:00 PM: Thursday Swiss");
      expect(ahead.text.startsWith("Hi,\n\nThursday Swiss is tomorrow at 7:00 PM. You're signed up.")).toBe(true);
      expect(ahead.html).toMatch(/<p style="[^"]*color:#C9B896;">Tomorrow<\/p>/);
    });

    it("names the day for a club that reminds further ahead", () => {
      const ahead = reminderEmail({ name: null, night, links, club, now: "2026-12-01T00:00:00Z" });
      expect(ahead.subject).toBe("Coming up: Thursday Swiss, Thursday, December 3");
      expect(ahead.text).toContain("Thursday Swiss is on Thursday, December 3 at 7:00 PM. You're signed up.");
      expect(ahead.html).toMatch(/<p style="[^"]*color:#C9B896;">Coming up<\/p>/);
      keepsTheVoice(ahead);
    });
  });

  describe("signing up for a night", () => {
    const email = signupEmail({ name: "Ellie Park", night, place: "in", links, club });

    it("names the night, its day, time, place and format, and when check-in opens", () => {
      expect(email.subject).toBe("You're signed up: Thursday Swiss, Thursday, December 3");
      expect(email.text).toContain("Hi Ellie Park,\n\nYou're signed up for Thursday Swiss.");
      expect(email.text).toContain(
        [
          "When: Thursday, December 3, 2026, 7:00 PM (Rookwood time)",
          "Where: The Back Room, 1200 Main St",
          "Format: 5 rounds of Swiss, 10+0",
          "Check-in opens at 6:30 PM.",
        ].join("\n"),
      );
      keepsTheVoice(email);
      endsWithTheWayOut(email);
    });

    it("carries both calendar buttons and the way back to the night", () => {
      expect(email.text).toContain(`Add to calendar: ${links.ics}`);
      expect(email.text).toContain("Add to Google Calendar: https://calendar.google.com/calendar/render?action=TEMPLATE&text=Thursday%20Swiss");
      expect(email.text).toContain(`The meetup in the app: ${APP}/nights/n-123`);
      expect(email.html).toMatch(htmlLink(links.ics, "Add to calendar"));
      expect(email.html.startsWith("<!doctype html>")).toBe(true);
    });

    it("tells someone on the waitlist where they stand", () => {
      const waiting = signupEmail({ name: null, night, place: "waiting", links, club });
      expect(waiting.subject).toBe("You're on the waitlist: Thursday Swiss, Thursday, December 3");
      expect(waiting.text.startsWith("Hi,\n\nYou're on the waitlist for Thursday Swiss.")).toBe(true);
      expect(waiting.text).toContain("Take yourself off the waitlist in the app.");
      keepsTheVoice(waiting);
    });

    it("leaves out the place for a night with none, and greets by name only when there is one", () => {
      const nowhere = signupEmail({ name: "  ", night: { ...night, location: null, address: null }, place: "in", links, club });
      expect(nowhere.text).not.toContain("Where:");
      expect(nowhere.text.startsWith("Hi,\n")).toBe(true);
    });

    it("escapes a name that looks like markup", () => {
      const odd = signupEmail({ name: "<Rook>", night: { ...night, name: "Rooks & Bishops" }, place: "in", links, club });
      expect(odd.html).toContain("Hi &lt;Rook&gt;,");
      expect(odd.html).toContain("Rooks &amp; Bishops");
    });
  });

  describe("a night that moved", () => {
    const moved = { ...night, startsAt: "2026-12-05T00:00:00Z", checkinOpensAt: "2026-12-04T23:30:00Z" };

    it("says what it was and what it is now", () => {
      const email = movedEmail({ name: "Ellie", night: moved, was: night, place: "in", links, club });
      expect(email.subject).toBe("Changed: Thursday Swiss has a new time");
      expect(email.text).toContain(
        "Thursday Swiss has a new time. It was Thursday, December 3, 2026, 7:00 PM, The Back Room, 1200 Main St. Here it is now:",
      );
      expect(email.text).toContain("When: Friday, December 4, 2026, 7:00 PM (Rookwood time)");
      expect(email.text).toContain("You're still signed up.");
      expect(email.text).toContain(`Add to calendar: ${links.ics}`);
      keepsTheVoice(email);
      endsWithTheWayOut(email);
    });

    it("says a new place, or a new time and place", () => {
      const place = movedEmail({ name: null, night: { ...night, location: "The Front Room" }, was: night, place: "waiting", links, club });
      expect(place.subject).toBe("Changed: Thursday Swiss has a new place");
      expect(place.text).toContain("You're still on the waitlist.");
      const both = movedEmail({ name: null, night: { ...moved, address: null }, was: { ...night, location: null, address: null }, place: "in", links, club });
      expect(both.subject).toBe("Changed: Thursday Swiss has a new time and place");
      expect(both.text).toContain("It was Thursday, December 3, 2026, 7:00 PM. Here it is now:");
    });
  });

  it("says a night is cancelled, with a file that marks the entry cancelled and the way to the next nights", () => {
    const email = cancelledEmail({ name: "Ellie", night, links: { ...links, app: `${APP}/` }, club });
    expect(email.subject).toBe("Cancelled: Thursday Swiss, Thursday, December 3");
    expect(email.text).toContain("Thursday Swiss on Thursday, December 3, 2026, 7:00 PM is cancelled.");
    expect(email.text).toContain(`Cancelled meetup for your calendar: ${links.ics}`);
    expect(email.text).toContain(`Rookwood Chess Club: ${APP}/`);
    keepsTheVoice(email);
    endsWithTheWayOut(email);
  });

  describe("signing up for a season", () => {
    const feed = "webcal://example.supabase.co/functions/v1/calendar?token=f-1";
    const later = { ...night, id: "n-200", name: "Casual Friday", startsAt: "2026-12-12T00:00:00Z", location: null, address: null };

    it("is one email that lists every night, soonest first, says who is waiting, and offers the feed", () => {
      const email = seasonEmail({
        name: "Ellie",
        season: { name: "Winter 2027" },
        nights: [
          { night: later, place: "waiting" },
          { night, place: "in" },
        ],
        links: { ...links, feed },
        club,
      });
      expect(email.subject).toBe("You're signed up for the season: Winter 2027");
      expect(email.text).toContain(
        [
          "The meetups so far:",
          "- Thursday, December 3, 2026, 7:00 PM, Thursday Swiss, The Back Room, 1200 Main St",
          "- Friday, December 11, 2026, 7:00 PM, Casual Friday, on the waitlist",
        ].join("\n"),
      );
      expect(email.text).toContain(`Subscribe to the calendar: ${feed}`);
      // In the HTML part each meetup is a row of a card: its day and time, then the rest.
      expect(email.html).toMatch(/The meetups so far:<\/p>\n<table /);
      expect(email.html).toMatch(/>Thursday, December 3, 2026, 7:00 PM<\/span><br>Thursday Swiss, The Back Room, 1200 Main St<\/td>/);
      expect(email.html).toMatch(/>Friday, December 11, 2026, 7:00 PM<\/span><br>Casual Friday, on the waitlist<\/td>/);
      expect(email.html).toMatch(htmlLink(feed, "Subscribe to the calendar"));
      expect(email.html).toMatch(htmlLink(`${APP}/`, "Rookwood Chess Club"));
      keepsTheVoice(email);
      endsWithTheWayOut(email);
    });

    it("says so when no night is open yet", () => {
      const email = seasonEmail({ name: null, season: { name: "Spring" }, nights: [], links: { ...links, feed }, club });
      expect(email.text).toContain("No meetups are open in it yet.");
      expect(email.html).not.toContain("<br>");
    });
  });

  describe("the HTML part", () => {
    const email = signupEmail({ name: "Ellie Park", night, place: "in", links, club });
    /** The words of the HTML part, as a mail app that shows no markup would have them. */
    const words = (html: string) =>
      html
        .replace(/<head>[\s\S]*<\/head>/, "")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/\s+/g, " ");

    it("is a whole page that says it is dark, with the subject as its title", () => {
      expect(email.html.startsWith('<!doctype html>\n<html lang="en">')).toBe(true);
      expect(email.html).toContain('<meta name="color-scheme" content="dark">');
      expect(email.html).toContain("<title>You&#39;re signed up: Thursday Swiss, Thursday, December 3</title>");
      expect(email.html.trimEnd().endsWith("</html>")).toBe(true);
    });

    it("opens with the club's name, what happened as a label, and the meetup's name as the heading", () => {
      const at = (text: string) => email.html.indexOf(text);
      expect(at(">Rookwood Chess Club</p>")).toBeGreaterThan(0);
      expect(at(">You&#39;re signed up</p>")).toBeGreaterThan(at(">Rookwood Chess Club</p>"));
      expect(email.html).toMatch(/<h1 style="[^"]+">Thursday Swiss<\/h1>/);
      expect(at("<h1")).toBeGreaterThan(at(">You&#39;re signed up</p>"));
      expect(at(">Hi Ellie Park,</p>")).toBeGreaterThan(at("<h1"));
    });

    it("gives an inbox the first sentence to show beside the subject", () => {
      expect(email.html).toMatch(/<div style="display:none;[^"]+">You&#39;re signed up for Thursday Swiss\.<\/div>/);
    });

    it("has the facts as labelled rows, in the order the plain text has them", () => {
      expect(words(email.html)).toContain(
        "When Thursday, December 3, 2026, 7:00 PM (Rookwood time) Where The Back Room, 1200 Main St Format 5 rounds of Swiss, 10+0 Check-in Opens at 6:30 PM",
      );
      const nowhere = signupEmail({ name: null, night: { ...night, location: null, address: null }, place: "in", links, club });
      expect(words(nowhere.html)).not.toContain("Where");
    });

    it("has one button, Add to calendar, and the other two links quiet on one line", () => {
      const button = email.html.match(/<a href="[^"]+" style="display:inline-block;[^"]+">([^<]+)<\/a>/g) ?? [];
      expect(button).toHaveLength(1);
      expect(button[0]).toContain(">Add to calendar</a>");
      expect(email.html).toMatch(/Add to Google Calendar<\/a><span style="[^"]+"> &nbsp;·&nbsp; <\/span><a href="[^"]+" style="[^"]+">The meetup in the app<\/a>/);
    });

    it("says the same as the plain text, in the same order", () => {
      const said = words(email.html);
      const parts = [
        "Hi Ellie Park,",
        "You're signed up for Thursday Swiss.",
        "Add to calendar",
        "Add to Google Calendar",
        "The meetup in the app",
        "Can't make it after all? Take yourself off in the app, so your space goes to someone else.",
        "Rookwood Chess Club. See you at the board.",
        "You get these emails about the meetups you sign up for.",
        "Stop calendar emails",
      ].map(escapeHtml);
      let from = 0;
      for (const part of parts) {
        const found = said.indexOf(part, from);
        expect(found, part).toBeGreaterThanOrEqual(from);
        from = found + part.length;
      }
    });

    it("marks a change the reader did not make in the red that asks for a look, and nothing else", () => {
      const label = (html: string, status: string) => new RegExp(`<p style="[^"]*color:(#[0-9A-F]{6});">${status}</p>`).exec(html)?.[1];
      const moved = movedEmail({ name: null, night: { ...night, location: "The Front Room" }, was: night, place: "in", links, club });
      const cancelled = cancelledEmail({ name: null, night, links, club });
      expect(label(moved.html, "Changed")).toBe("#E8774F");
      expect(label(cancelled.html, "Cancelled")).toBe("#E8774F");
      expect(label(email.html, "You&#39;re signed up")).toBe("#C9B896");
      expect(label(signupEmail({ name: null, night, place: "waiting", links, club }).html, "You&#39;re on the waitlist")).toBe("#C9B896");
      expect(label(movedInEmail({ name: null, night, links, club }).html, "You&#39;re in")).toBe("#C9B896");
      // The cancelled meetup's file is that email's button; the way to the app is quiet.
      expect(cancelled.html).toMatch(/style="display:inline-block;[^"]+">Cancelled meetup for your calendar<\/a>/);
      expect(cancelled.html).toMatch(htmlLink(`${APP}/`, "Rookwood Chess Club"));
    });

    it("needs no image, no stylesheet and no script", () => {
      for (const one of [email, cancelledEmail({ name: null, night, links, club })]) {
        expect(one.html).not.toMatch(/<img|<link|<style|<script|url\(/);
      }
    });
  });
});

describe("another club's emails", () => {
  const riverside: Club = {
    name: "Riverside Chess & Tea",
    contactEmail: "hello@riverside.example",
    timeZone: "Europe/London",
    timeZoneName: "London",
    siteUrl: "https://riverside.example",
  };

  it("carry that club's name, and its days and times on its own clock", () => {
    const email = signupEmail({ name: "Ellie", night, place: "in", links, club: riverside });
    // Midnight UTC in December is midnight in London: the night is on the Friday there.
    expect(email.subject).toBe("You're signed up: Thursday Swiss, Friday, December 4");
    expect(email.text).toContain("When: Friday, December 4, 2026, 12:00 AM (London time)");
    expect(email.text).toContain("Riverside Chess & Tea. See you at the board.");
    expect(email.html).toContain(">Riverside Chess &amp; Tea</p>");
    expect(email.html).toContain("ctz=Europe%2FLondon");
    expect(email.text + email.html).not.toContain("Rookwood");

    const season = seasonEmail({ name: null, season: { name: "Spring" }, nights: [], links: { ...links, feed: "webcal://x" }, club: riverside });
    expect(season.html).toMatch(htmlLink(`${APP}/`, "Riverside Chess & Tea"));
  });
});
