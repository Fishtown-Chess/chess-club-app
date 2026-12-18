import { DEFAULT_WORDING } from "../wording/defaults";
import {
  DEFAULT_BAN_DAYS,
  NOTE_MOST,
  REASON_MOST,
  banDay,
  banQuestion,
  bansInForce,
  checkBan,
  checkConcern,
  earlierBans,
  endedAt,
  inForce,
  isSuspended,
  liftQuestion,
  newBanDraft,
  ruleChoices,
  ruleLabel,
  suspendedHeading,
  untilWords,
  type Ban,
} from "./bans";

// 7 PM in Rookwood on Sunday 15 November 2026.
const NOW = new Date("2026-11-16T00:00:00Z");

const ban = (overrides: Partial<Ban> = {}): Ban => ({
  id: "b1",
  player: { userId: "u-pete", displayName: "Pete Novak" },
  by: { userId: "u-marcus", displayName: "Marcus Bell" },
  reason: "Shouted at his opponent.",
  rule: "no-harassment",
  startsAt: "2026-11-10T00:00:00Z",
  endsAt: "2026-12-15T05:00:00Z",
  liftedAt: null,
  liftedBy: null,
  ...overrides,
});

describe("whether a ban is in force", () => {
  it("is from its start until its end, and not once it is lifted", () => {
    expect(inForce(ban(), NOW)).toBe(true);
    expect(inForce(ban({ endsAt: null }), NOW)).toBe(true);
    expect(inForce(ban({ liftedAt: "2026-11-12T00:00:00Z" }), NOW)).toBe(false);
    expect(inForce(ban({ endsAt: "2026-11-16T00:00:00Z" }), NOW)).toBe(false);
    expect(inForce(ban({ startsAt: "2026-11-17T00:00:00Z" }), NOW)).toBe(false);
  });

  it("keeps the bans in force by player, and the ones that ended apart, newest first", () => {
    const old = ban({ id: "b0", startsAt: "2026-08-01T00:00:00Z", endsAt: "2026-08-15T04:00:00Z" });
    const older = ban({ id: "b-1", startsAt: "2026-05-01T00:00:00Z", endsAt: null, liftedAt: "2026-05-03T00:00:00Z" });
    const other = ban({ id: "b2", player: { userId: "u-ana", displayName: "Ana" }, liftedAt: "2026-11-11T00:00:00Z" });
    expect([...bansInForce([ban(), old, other], NOW)]).toEqual([["u-pete", ban()]]);
    expect(earlierBans([older, ban(), old, other], "u-pete", NOW).map((b) => b.id)).toEqual(["b0", "b-1"]);
    expect(endedAt(old)).toBe("2026-08-15T04:00:00Z");
    expect(endedAt(older)).toBe("2026-05-03T00:00:00Z");
  });

  it("takes a session's suspension at its word until its date has passed", () => {
    expect(isSuspended(undefined, NOW)).toBe(false);
    expect(isSuspended({ until: null }, NOW)).toBe(true);
    expect(isSuspended({ until: "2026-12-15T05:00:00Z" }, NOW)).toBe(true);
    // Read before it ended: the database already lets them back in, and so does the app.
    expect(isSuspended({ until: "2026-11-15T05:00:00Z" }, NOW)).toBe(false);
  });
});

describe("the words", () => {
  it("names the day a ban ends on the club's clock, as the ticket writes it, with the year when it is another", () => {
    // Midnight in Rookwood is 5 AM in London in winter.
    expect(banDay("2026-12-15T05:00:00Z", NOW)).toBe("15 December");
    expect(banDay("2027-03-12T05:00:00Z", NOW)).toBe("12 March 2027");
    // Late on 14 November in Rookwood, already the 15th in London.
    expect(banDay("2026-11-15T03:00:00Z", NOW)).toBe("14 November");
  });

  it("heads the suspended page with until when, or from the club", () => {
    expect(suspendedHeading("2027-03-12T05:00:00Z", new Date("2027-01-02T00:00:00Z"))).toBe("Your account is suspended until 12 March");
    expect(suspendedHeading(null, NOW)).toBe("Your account is suspended from the club");
  });

  it("says on People how long a ban has left", () => {
    expect(untilWords(ban(), NOW)).toBe("Until 15 December");
    expect(untilWords(ban({ endsAt: null }), NOW)).toBe("Until lifted");
  });

  it("asks before a ban and before lifting one, and says the player is told when but not why", () => {
    expect(banQuestion({ userId: "u-pete", displayName: "Pete Novak" })).toEqual({
      ask: "Ban Pete Novak from the club?",
      says: "Pete won't be able to say they're coming, check in or play until the ban ends, and their places on meetups to come are given up. They'll see that their account is suspended and until when, and how to write to the club. They won't see why.",
      yes: "Ban from the club",
    });
    expect(liftQuestion(ban())).toEqual({
      ask: "Lift the ban on Pete Novak?",
      says: "Pete will be able to say they're coming, check in and play again straight away. Places the ban gave up don't come back.",
      yes: "Lift the ban",
    });
  });

  it("uses no em dashes and no emojis", () => {
    const words = [banQuestion(ban().player).says, liftQuestion(ban()).says, suspendedHeading(null, NOW), untilWords(ban(), NOW)];
    for (const line of words) {
      expect(line).not.toMatch(/\u2014/);
      expect(line).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });
});

describe("the rules a ban can name", () => {
  it("offers every rule on /rules a player can break, by its id, under its heading, in its first sentence", () => {
    const choices = ruleChoices();
    // A line that only says how a game goes (settling it, a draw, the steps of a dispute) is not offered.
    const written = DEFAULT_WORDING.rules.groups.flatMap((group) => group.rules.filter((rule) => !rule.explains).map((rule) => rule.id));
    expect(written).not.toContain("disputes");
    expect(written).toContain("touch-move");
    expect(choices.map((choice) => choice.id)).toEqual(written);
    expect(choices.find((choice) => choice.id === "no-outside-help")).toEqual({
      id: "no-outside-help",
      group: "Fair play",
      label: "No engines, apps or outside help during a game.",
    });
    expect(choices.find((choice) => choice.id === "respect-no")?.label).toBe('Respect "no" the first time.');
  });

  it("offers only ids the database takes", () => {
    for (const choice of ruleChoices()) expect(choice.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it("says a rule's words for its id, and nothing for one the page no longer has", () => {
    expect(ruleLabel("photos-ok")).toBe("No photos or video of someone without their OK.");
    expect(ruleLabel("no-such-rule")).toBeNull();
  });

  it("leaves out a rule whose words are a list", () => {
    expect(ruleChoices([{ id: "g", heading: "G", rules: [{ id: "a", says: "Plain." }, { id: "b", says: { items: ["One.", "Two."] } }] }])).toEqual([
      { id: "a", group: "G", label: "Plain." },
    ]);
  });

  it("names a rule in words alone: a link by its label, the club by its name", () => {
    const rules = [{ id: "a", says: "Read [the terms](/terms) before your first game at {club}. Then play." }];
    expect(ruleChoices([{ id: "g", heading: "G", rules }])).toEqual([
      { id: "a", group: "G", label: "Read the terms before your first game at Rookwood Chess Club." },
    ]);
  });
});

describe("the ban form", () => {
  it("opens on a ban until 30 days from today, with no reason and no rule", () => {
    expect(DEFAULT_BAN_DAYS).toBe(30);
    expect(newBanDraft(NOW)).toEqual({ length: "date", until: "2026-12-15", reason: "", rule: "" });
  });

  it("makes a ban that ends at the start of its day on the club's clock, the reason trimmed", () => {
    expect(checkBan("u-pete", { length: "date", until: "2026-12-15", reason: "  Shouted.  ", rule: "no-harassment" }, NOW)).toEqual({
      ban: { userId: "u-pete", endsAt: "2026-12-15T05:00:00.000Z", reason: "Shouted.", rule: "no-harassment" },
    });
    // In summer the club's clock is four hours behind.
    expect(checkBan("u-pete", { length: "date", until: "2027-07-01", reason: "x", rule: "" }, NOW)).toEqual({
      ban: { userId: "u-pete", endsAt: "2027-07-01T04:00:00.000Z", reason: "x", rule: null },
    });
  });

  it("makes a ban until lifted, whatever the date says", () => {
    expect(checkBan("u-pete", { length: "lifted", until: "", reason: "Threats.", rule: "" }, NOW)).toEqual({
      ban: { userId: "u-pete", endsAt: null, reason: "Threats.", rule: null },
    });
  });

  it("refuses a reason that is missing or too long, and a day that is not after today", () => {
    expect(checkBan("u", { length: "date", until: "2026-11-15", reason: " ", rule: "" }, NOW)).toEqual({
      problems: { until: "until-past", reason: "reason-missing" },
    });
    expect(checkBan("u", { length: "date", until: "", reason: "x".repeat(REASON_MOST + 1), rule: "" }, NOW)).toEqual({
      problems: { until: "until-missing", reason: "reason-long" },
    });
    expect("ban" in checkBan("u", { length: "date", until: "2026-11-16", reason: "x".repeat(REASON_MOST), rule: "" }, NOW)).toBe(true);
  });
});

describe("a concern's note", () => {
  it("is needed, and short", () => {
    expect(checkConcern("  ")).toBe("note-missing");
    expect(checkConcern("x".repeat(NOTE_MOST + 1))).toBe("note-long");
    expect(checkConcern(` ${"x".repeat(NOTE_MOST)} `)).toBeNull();
  });
});
