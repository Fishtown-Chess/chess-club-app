import { DEMO_CLUB } from "../demo/club";
import { icsHref, nightIcs, offersCalendar, type CalendarNight } from "./calendar";

// The entry itself is built and tested in packages/rules (calendar.test.ts); what is
// the browser's alone is tested here.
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

describe("the .ics download", () => {
  it("is a calendar file the browser downloads", () => {
    const ics = nightIcs(night, "https://rookwood.example.com", new Date("2026-11-20T15:04:05Z"), DEMO_CLUB);
    const href = icsHref(ics);
    expect(href.startsWith("data:text/calendar;charset=utf-8,")).toBe(true);
    expect(decodeURIComponent(href.slice(href.indexOf(",") + 1))).toBe(ics);
  });
});

describe("offersCalendar", () => {
  const before = new Date("2026-12-03T22:00:00Z");
  const open = { status: "open" as const, startsAt: night.startsAt };

  it("offers a night still to come to a player who has a place on it", () => {
    expect(offersCalendar(open, true, before)).toBe(true);
  });

  it("offers nothing to someone not coming, once the night has started, or for a night that is closed or cancelled", () => {
    expect(offersCalendar(open, false, before)).toBe(false);
    expect(offersCalendar(open, true, new Date(night.startsAt))).toBe(false);
    expect(offersCalendar({ ...open, status: "closed" }, true, before)).toBe(false);
    expect(offersCalendar({ ...open, status: "cancelled" }, true, before)).toBe(false);
  });
});
