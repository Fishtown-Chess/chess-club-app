// The club the demo is of when a checkout has no club/demo/club.ts, and the club every test is
// written against: a made-up club in a made-up town that keeps New York's clock, so a test of a
// day or an hour is about a clock that is not UTC and changes twice a year.
import type { DemoClub } from "../../demo/its-club";

export const club: DemoClub = {
  club: {
    name: "Rookwood Chess Club",
    contactEmail: "hello@rookwood.example.com",
    timeZone: "America/New_York",
    timeZoneName: "Rookwood",
    siteUrl: "https://rookwood.example.com",
  },
  league: { name: "Rookwood Chess Club", slug: "rookwood-chess-club" },
  place: "The back room, Main St",
  // A made-up address in the shape of a real one, so the venue link opens a map with something to look for.
  address: "1200 Main St, Rookwood, PA 19000",
};
