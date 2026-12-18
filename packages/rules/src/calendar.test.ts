import { describe, expect, it } from "vitest";
import {
  calendarDetails,
  calendarFeed,
  calendarPlace,
  clockTime,
  describeNight,
  escapeText,
  foldLine,
  googleCalendarUrl,
  icsFileName,
  longDay,
  nightEnds,
  nightIcs,
  nightLink,
  swissNightMinutes,
  utcStamp,
  type CalendarNight,
} from "./calendar.ts";
import { clubDomain, type Club } from "./club.ts";

const ORIGIN = "https://rookwood.example.com";
const CLUB: Club = {
  name: "Rookwood Chess Club",
  contactEmail: "hello@rookwood.example.com",
  timeZone: "America/New_York",
  timeZoneName: "Rookwood",
  siteUrl: ORIGIN,
};
// A Thursday in December: 7:00 PM in Rookwood is midnight UTC, the next day.
const night: CalendarNight = {
  id: "n-123",
  name: "Thursday Swiss",
  format: "swiss",
  startsAt: "2026-12-04T00:00:00Z",
  checkinOpensAt: "2026-12-03T23:30:00Z",
  location: "The Back Room",
  address: "1200 Main St, Rookwood, PA 19000",
  rounds: 5,
  timeControl: { minutes: 10, increment: 0 },
};
const NOW = new Date("2026-11-20T15:04:05.678Z");

/** The file's lines, unfolded, as a calendar reads them. */
const unfolded = (ics: string) => ics.replace(/\r\n /g, "").split("\r\n");

describe("a night in a calendar", () => {
  it("ends a Swiss night when its games should be over, by the form's estimate", () => {
    // Five rounds of 10+0: 5 x (2 x 10 + 5) = 125 minutes, to the quarter hour: 2 hours.
    expect(nightEnds(night).toISOString()).toBe("2026-12-04T02:00:00.000Z");
    // 3 rounds of 15+10: 3 x (2 x (15 + 40 x 10 / 60) + 5) = 145, to the quarter hour: 150.
    expect(nightEnds({ ...night, rounds: 3, timeControl: { minutes: 15, increment: 10 } }).toISOString()).toBe("2026-12-04T02:30:00.000Z");
  });

  it("gives a night with no set rounds three hours: a casual night, the Ladder, or a Swiss night that doesn't say", () => {
    expect(nightEnds({ ...night, format: "casual" }).toISOString()).toBe("2026-12-04T03:00:00.000Z");
    expect(nightEnds({ ...night, format: "ladder" }).toISOString()).toBe("2026-12-04T03:00:00.000Z");
    expect(nightEnds({ ...night, rounds: null }).toISOString()).toBe("2026-12-04T03:00:00.000Z");
  });

  it("links back to the night's page, whatever the origin ends with", () => {
    expect(nightLink(night, ORIGIN)).toBe("https://rookwood.example.com/nights/n-123");
    expect(nightLink(night, `${ORIGIN}/`)).toBe("https://rookwood.example.com/nights/n-123");
  });

  it("says the venue and the address, or whichever the night has", () => {
    expect(calendarPlace(night)).toBe("The Back Room, 1200 Main St, Rookwood, PA 19000");
    expect(calendarPlace({ location: "The Back Room", address: null })).toBe("The Back Room");
    expect(calendarPlace({ location: null, address: " 1200 Main St " })).toBe("1200 Main St");
    expect(calendarPlace({ location: " " })).toBe("");
  });

  it("describes the night: its format, when check-in opens on the club's clock, and the link", () => {
    expect(calendarDetails(night, ORIGIN, CLUB)).toBe(
      "5 rounds of Swiss, 10+0.\nCheck-in opens at 6:30 PM.\nhttps://rookwood.example.com/nights/n-123",
    );
  });

  it("writes times in UTC, without the seconds' fraction", () => {
    expect(utcStamp(NOW)).toBe("20261120T150405Z");
  });

  it("escapes backslashes, semicolons, commas and line breaks, and nothing else", () => {
    expect(escapeText("Rook; Bishop, Knight\\Pawn\nKing\r\nQueen\rEnd: 'ok'")).toBe("Rook\\; Bishop\\, Knight\\\\Pawn\\nKing\\nQueen\\nEnd: 'ok'");
  });

  describe("folding", () => {
    it("leaves a line of 75 octets alone", () => {
      const line = "x".repeat(75);
      expect(foldLine(line)).toBe(line);
    });

    it("folds a longer line at 75 octets, then 74 after each leading space", () => {
      const folded = foldLine("x".repeat(75 + 74 + 10));
      const parts = folded.split("\r\n");
      expect(parts.map((part) => part.length)).toEqual([75, 75, 11]);
      expect(parts.slice(1).every((part) => part.startsWith(" "))).toBe(true);
      expect(folded.replace(/\r\n /g, "")).toBe("x".repeat(159));
    });

    it("counts octets, not characters, and never splits one", () => {
      // "é" is two octets in UTF-8: 37 of them is 74 octets, and the 38th would make 76.
      const folded = foldLine("é".repeat(40));
      const [first, second] = folded.split("\r\n");
      expect(new TextEncoder().encode(first).length).toBe(74);
      expect(second).toBe(" ééé");
      // A pigeon is four octets, in two UTF-16 halves that stay together.
      const pigeon = foldLine(`${"x".repeat(73)}\u{1F426}`);
      expect(pigeon).toBe(`${"x".repeat(73)}\r\n \u{1F426}`);
    });
  });

  describe("the .ics file", () => {
    const ics = nightIcs(night, ORIGIN, NOW, CLUB);

    it("is one event between CRLF lines, ending with one", () => {
      expect(ics.endsWith("\r\n")).toBe(true);
      expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
      const lines = unfolded(ics);
      expect(lines.slice(0, 6)).toEqual(["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Rookwood Chess Club//Club nights//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "BEGIN:VEVENT"]);
      expect(lines.slice(-3)).toEqual(["END:VEVENT", "END:VCALENDAR", ""]);
    });

    it("has a UID for the night that stays the same, the times in UTC, the name, the place and the details", () => {
      const lines = unfolded(ics);
      expect(lines).toContain("UID:n-123@rookwood.example.com");
      expect(lines).toContain("DTSTAMP:20261120T150405Z");
      expect(lines).toContain("DTSTART:20261204T000000Z");
      expect(lines).toContain("DTEND:20261204T020000Z");
      expect(lines).toContain("SUMMARY:Thursday Swiss");
      expect(lines).toContain("LOCATION:The Back Room\\, 1200 Main St\\, Rookwood\\, PA 19000");
      expect(lines).toContain(
        "DESCRIPTION:5 rounds of Swiss\\, 10+0.\\nCheck-in opens at 6:30 PM.\\nhttps://rookwood.example.com/nights/n-123",
      );
      expect(lines).toContain("URL:https://rookwood.example.com/nights/n-123");
      expect(nightIcs(night, ORIGIN, new Date(), CLUB).match(/UID:.*/)?.[0]).toBe("UID:n-123@rookwood.example.com");
    });

    it("folds every line to 75 octets", () => {
      const raw = ics.split("\r\n");
      expect(raw.some((line) => line.startsWith(" "))).toBe(true);
      expect(raw.every((line) => new TextEncoder().encode(line).length <= 75)).toBe(true);
    });

    it("leaves out LOCATION for a night with no place", () => {
      expect(unfolded(nightIcs({ ...night, location: null, address: null }, ORIGIN, NOW, CLUB)).some((line) => line.startsWith("LOCATION"))).toBe(false);
    });

    it("keeps the club's 7 PM across the clock change: 23:00 UTC in summer, midnight in winter", () => {
      const summer = { ...night, startsAt: "2026-10-29T23:00:00Z", checkinOpensAt: "2026-10-29T22:30:00Z" };
      const lines = unfolded(nightIcs(summer, ORIGIN, NOW, CLUB));
      expect(lines).toContain("DTSTART:20261029T230000Z");
      expect(lines.find((line) => line.startsWith("DESCRIPTION"))).toContain("Check-in opens at 6:30 PM.");
      // The first week of November, after the clocks go back: the same 7 PM is an hour later in UTC.
      const winter = { ...night, startsAt: "2026-11-06T00:00:00Z", checkinOpensAt: "2026-11-05T23:30:00Z" };
      expect(unfolded(nightIcs(winter, ORIGIN, NOW, CLUB))).toContain("DTSTART:20261106T000000Z");
      expect(unfolded(nightIcs(winter, ORIGIN, NOW, CLUB)).find((line) => line.startsWith("DESCRIPTION"))).toContain("Check-in opens at 6:30 PM.");
    });

    it("downloads as a calendar file with the night's name", () => {
      expect(icsFileName(night)).toBe("thursday-swiss.ics");
      expect(icsFileName({ name: "Café Night: Round 2!" })).toBe("cafe-night-round-2.ics");
      expect(icsFileName({ name: "♞♞" })).toBe("club-night.ics");
    });
  });

  describe("the Google Calendar link", () => {
    it("opens a new event with the name, the times, the details, the place and the club's time zone", () => {
      const url = new URL(googleCalendarUrl(night, ORIGIN, CLUB));
      expect(`${url.origin}${url.pathname}`).toBe("https://calendar.google.com/calendar/render");
      expect(url.searchParams.get("action")).toBe("TEMPLATE");
      expect(url.searchParams.get("text")).toBe("Thursday Swiss");
      expect(url.searchParams.get("dates")).toBe("20261204T000000Z/20261204T020000Z");
      expect(url.searchParams.get("details")).toBe(calendarDetails(night, ORIGIN, CLUB));
      expect(url.searchParams.get("location")).toBe("The Back Room, 1200 Main St, Rookwood, PA 19000");
      expect(url.searchParams.get("ctz")).toBe("America/New_York");
      // The dates keep their slash; everything else is encoded.
      expect(googleCalendarUrl(night, ORIGIN, CLUB)).toContain("&dates=20261204T000000Z/20261204T020000Z&");
    });

    it("leaves out the place for a night with none", () => {
      expect(new URL(googleCalendarUrl({ ...night, location: null, address: null }, ORIGIN, CLUB)).searchParams.has("location")).toBe(false);
    });
  });
});

describe("the club's clock and the night's line", () => {
  it("tells the time and the day in Rookwood, with the year", () => {
    expect(clockTime("2026-11-20T00:00:00Z", CLUB.timeZone)).toBe("7:00 PM");
    expect(clockTime("2026-07-02T23:00:00Z", CLUB.timeZone)).toBe("7:00 PM");
    expect(longDay("2026-12-04T00:00:00Z", CLUB.timeZone)).toBe("Thursday, December 3, 2026");
  });

  it("says how many rounds and how fast, for every format", () => {
    expect(describeNight(night)).toBe("5 rounds of Swiss, 10+0");
    expect(describeNight({ ...night, rounds: 1, timeControl: { minutes: 1, increment: 1 } })).toBe("1 round of Swiss, 1+1");
    expect(describeNight({ ...night, timeControl: { minutes: 5, increment: 3 } })).toBe("5 rounds of Swiss, 5+3");
    expect(describeNight({ ...night, rounds: null })).toBe("Swiss, 10+0");
    expect(describeNight({ ...night, format: "ladder" })).toBe("The Ladder, 10+0");
    expect(describeNight({ ...night, format: "casual" })).toBe("Casual meetup, unrated");
  });

  it("estimates a Swiss night to the quarter hour, and never under fifteen minutes", () => {
    expect(swissNightMinutes(5, { minutes: 10, increment: 0 })).toBe(120);
    expect(swissNightMinutes(1, { minutes: 1, increment: 0 })).toBe(15);
  });
});

describe("a night that moved or was called off", () => {
  it("carries how often it moved, so a calendar replaces the entry", () => {
    expect(unfolded(nightIcs(night, ORIGIN, NOW, CLUB))).toContain("SEQUENCE:0");
    expect(unfolded(nightIcs({ ...night, sequence: 3 }, ORIGIN, NOW, CLUB))).toContain("SEQUENCE:3");
    expect(unfolded(nightIcs(night, ORIGIN, NOW, CLUB))).toContain("STATUS:CONFIRMED");
  });

  it("marks a cancelled night cancelled, in its status and its title", () => {
    const lines = unfolded(nightIcs({ ...night, cancelled: true, sequence: 1 }, ORIGIN, NOW, CLUB));
    expect(lines).toContain("STATUS:CANCELLED");
    expect(lines).toContain("SUMMARY:Cancelled: Thursday Swiss");
    expect(lines).toContain("SEQUENCE:1");
  });
});

describe("the calendar feed", () => {
  const later: CalendarNight = { ...night, id: "n-200", name: "Casual Friday", format: "casual", startsAt: "2026-12-12T00:00:00Z", sequence: 2 };
  const sameTime: CalendarNight = { ...night, id: "n-100" };

  it("names itself, asks to be looked at every few hours, and lists the nights soonest first", () => {
    const lines = unfolded(calendarFeed([later, night, sameTime], ORIGIN, NOW, CLUB));
    expect(lines.slice(0, 9)).toEqual([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Rookwood Chess Club//Club nights//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "X-WR-CALNAME:Rookwood Chess Club",
      "X-WR-TIMEZONE:America/New_York",
      "REFRESH-INTERVAL;VALUE=DURATION:PT4H",
      "X-PUBLISHED-TTL:PT4H",
    ]);
    expect(lines.filter((line) => line.startsWith("UID:"))).toEqual([
      "UID:n-100@rookwood.example.com",
      "UID:n-123@rookwood.example.com",
      "UID:n-200@rookwood.example.com",
    ]);
    expect(lines).toContain("SEQUENCE:2");
    expect(lines.slice(-2)).toEqual(["END:VCALENDAR", ""]);
  });

  it("is an empty calendar with no nights, which a calendar app still accepts", () => {
    expect(unfolded(calendarFeed([], ORIGIN, NOW, CLUB)).filter((line) => line.startsWith("BEGIN:VEVENT"))).toEqual([]);
  });
});

describe("another club's calendar", () => {
  const riverside: Club = {
    name: "Riverside; Chess, Tea",
    contactEmail: "hello@riverside.example",
    timeZone: "Europe/London",
    timeZoneName: "London",
    siteUrl: "https://nights.riverside.example",
  };

  it("names its entries after the site's host, whatever the address has around it", () => {
    expect(clubDomain(riverside)).toBe("nights.riverside.example");
    expect(clubDomain({ siteUrl: "http://localhost:5173" })).toBe("localhost");
    expect(clubDomain(CLUB)).toBe("rookwood.example.com");
  });

  it("carries the club's name and zone, and tells the time on the club's clock", () => {
    const lines = unfolded(calendarFeed([night], ORIGIN, NOW, riverside));
    expect(lines).toContain("PRODID:-//Riverside\\; Chess\\, Tea//Club nights//EN");
    expect(lines).toContain("X-WR-CALNAME:Riverside\\; Chess\\, Tea");
    expect(lines).toContain("X-WR-TIMEZONE:Europe/London");
    expect(lines).toContain("UID:n-123@nights.riverside.example");
    // 23:30 UTC in December is 11:30 PM in London.
    expect(calendarDetails(night, ORIGIN, riverside)).toContain("Check-in opens at 11:30 PM.");
    expect(new URL(googleCalendarUrl(night, ORIGIN, riverside)).searchParams.get("ctz")).toBe("Europe/London");
    expect(lines.join("\n")).not.toContain("Rookwood Chess Club");
  });
});
