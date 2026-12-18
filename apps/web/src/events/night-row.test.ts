import { intervalSeconds } from "./night-row";

describe("a Postgres interval, as the API writes it", () => {
  it.each([
    // A Swiss night's confirm window, as the database gives it and as it was before (supabase/README.md).
    ["00:03:00", 180],
    ["00:15:00", 900],
    ["00:01:30", 90],
    ["00:00:45", 45],
    ["01:00:00", 3_600],
    ["36:00:00", 129_600],
    ["1 day", 86_400],
    ["1 day 00:03:00", 86_580],
    ["2 days 01:00:00", 176_400],
    ["00:00:01.5", 1.5],
    [" 00:03:00 ", 180],
  ])("reads %j as %d seconds", (interval, seconds) => {
    expect(intervalSeconds(interval)).toBe(seconds);
  });

  it.each([
    ["no length at all", "00:00:00"],
    ["a length that runs backwards", "-00:03:00"],
    ["months, which have no fixed length", "1 mon"],
    ["years", "1 year 2 mons"],
    ["words", "three minutes"],
    ["nothing", ""],
    ["a missing column", undefined],
    ["null", null],
    ["a number", 180],
  ])("reads %s as unknown", (_what, interval) => {
    expect(intervalSeconds(interval)).toBeNull();
  });
});
