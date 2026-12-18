import {
  checkProfile,
  draftFrom,
  isDefaultName,
  nameKey,
  needsProfile,
  sameName,
  tidyName,
  tonightChange,
  type ProfileDraft,
  changeInWords,
  formatChange,
  visibleLength,
} from "./profile";

const draft = (part: Partial<ProfileDraft> = {}): ProfileDraft => ({ name: "Rosa Rookie", rating: "", source: "", hidden: false, ...part });

describe("isDefaultName", () => {
  const id = "0c875af8-1111-4222-8333-444455556666";

  it("recognises the name the database makes up for an email sign-up", () => {
    expect(isDefaultName("Player 0c875af8", id)).toBe(true);
  });

  it.each(["Rosa Rookie", "Player One", "Player 0c875af", "player 0c875af8", "Player 12345678"])(
    "does not mistake %j for it",
    (name) => {
      expect(isDefaultName(name, id)).toBe(false);
    },
  );
});

describe("sameName", () => {
  it.each([
    ["Sam", "sam"],
    ["Sam Lee", "  sam   LEE "],
    ["Zoë", "ZOË"],
  ])("%j and %j are one name", (a, b) => {
    expect(sameName(a, b)).toBe(true);
  });

  it.each([
    ["Sam", "Sam K"],
    ["Sam Lee", "SamLee"],
    ["Zoe", "Zoë"],
  ])("%j and %j are two names", (a, b) => {
    expect(sameName(a, b)).toBe(false);
  });

  // Each of these took "Priya Raman" while the database compared lower() alone.
  it.each(["Priya Raman ", "Priya  Raman", "Priya\u00A0Raman", "Priya\u200B Raman", "Pri\u200Bya Raman", "PRIYA\u3164RAMAN"])(
    "%j is Priya Raman's name",
    (name) => {
      expect(sameName(name, "Priya Raman")).toBe(true);
    },
  );
});

// The same cases as name_key() in supabase/tests/42_names_numbers_and_an_undo_that_puts_a_report_back.sql:
// the app and the database tell two names apart alike.
describe("nameKey", () => {
  it.each([
    ["Priya Raman", "priya raman"],
    [" Priya Raman ", "priya raman"],
    ["Priya   Raman", "priya raman"],
    ["\tPRIYA\nRAMAN\u2003", "priya raman"],
    ["Priya\u00A0\u202FRaman", "priya raman"],
    ["Pri\u200Bya\u200D Raman\uFEFF", "priya raman"],
    ["\u202EPriya Raman\u202C", "priya raman"],
    ["Priya\u3164Raman", "priya raman"],
    ["Priya\u2800\u115FRaman", "priya raman"],
    ["Priya \u200B Raman", "priya raman"],
    ["Rene\u0301e", "ren\u00E9e"],
    ["REN\u00C9E", "ren\u00E9e"],
    ["Nasr\u200Cin", "nasrin"],
    ["Zo\u00EB", "zo\u00EB"],
  ])("%j reads as %j", (name, key) => {
    expect(nameKey(name)).toBe(key);
  });

  it("keeps a letter of another alphabet that looks like a Latin one apart, as the database does", () => {
    // A Cyrillic a. Out of reach without Unicode's confusables table.
    expect(nameKey("Priy\u0430 Raman")).not.toBe(nameKey("Priya Raman"));
  });

  it("makes each character visibleLength() does not count a space or nothing, and no other character either", () => {
    // Every code point the database can hold that has_visible_text()'s list could reach: the whole
    // first plane and the other planes' blocks the list takes from. Between two letters a character
    // that takes up room is one space, one that takes none is nothing, and one that shows stays.
    const codes = [
      ...Array.from({ length: 0xffff }, (_, i) => i + 1),
      ...Array.from({ length: 0x20 }, (_, i) => 0x1bc90 + i),
      ...Array.from({ length: 0x30 }, (_, i) => 0x1d160 + i),
      ...Array.from({ length: 0x220 }, (_, i) => 0xdfff0 + i),
    ].filter((code) => code < 0xd800 || code > 0xdfff);
    const room: number[] = [];
    let none = 0;
    for (const code of codes) {
      const char = String.fromCodePoint(code);
      const key = nameKey(`a${char}b`);
      const drawsNothing = visibleLength(char) === 0;
      if (key === "a b") room.push(code);
      else if (key === "ab") none += 1;
      expect(drawsNothing, `U+${code.toString(16)}`).toBe(key === "a b" || key === "ab");
    }
    // The database's test counts the same: 30 that take up room and 494 that take none.
    expect(room).toEqual([
      0x9, 0xa, 0xb, 0xc, 0xd, 0x20, 0x85, 0xa0, 0x115f, 0x1160, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006,
      0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x2800, 0x3000, 0x3164, 0xffa0,
    ]);
    expect(none).toBe(494);
  });
});

describe("tidyName", () => {
  it.each([
    ["  Rosa   Rookie ", "Rosa Rookie"],
    ["Rosa\u00A0\u2003Rookie", "Rosa Rookie"],
    ["\u3000Rosa\tRookie\n", "Rosa Rookie"],
    ["Rosa\u0085Rookie", "Rosa Rookie"],
    // What draws nothing but is not white space stays in the name: the key looks past it.
    ["Nasr\u200Cin", "Nasr\u200Cin"],
    ["Rosa\u3164Rookie", "Rosa\u3164Rookie"],
    ["\uFEFFRosa", "\uFEFFRosa"],
  ])("%j is saved as %j, as the database saves it", (text, saved) => {
    expect(tidyName(text)).toBe(saved);
  });
});

// The same cases as has_visible_text() in supabase/tests/36_guardrails_on_played_nights_names_and_times.sql:
// the form and the database agree on what shows.
describe("visibleLength", () => {
  it.each([
    "",
    " ",
    "\t\n \r",
    "\u200B\u200B\u200B",
    "\u00A0",
    "\u3000",
    "\uFEFF",
    "\u202E",
    "\u3164\u3164",
    "\u115F\u1160",
    "\u2800",
    "\uFE0F",
    "\u{E0041}",
    "\u00AD",
    "\u200D\u2060",
  ])("%j shows nothing", (text) => {
    expect(visibleLength(text)).toBe(0);
  });

  it.each([
    ["Ada", 3],
    ["Jos\u00E9", 4],
    ["\u674E\u5C0F\u9F8D", 3],
    ["\u05D0\u05D1\u05D9", 3],
    ["D'Arcy", 6],
    ["\u265E", 1],
    ["\u{1F600}", 1],
    ["Nasr\u200Cin", 6],
    ["a\u0301", 2],
    [" \u200BA\u200B ", 1],
  ])("%j shows %i", (text, shown) => {
    expect(visibleLength(text)).toBe(shown);
  });
});

describe("checkProfile", () => {
  it("accepts a name on its own", () => {
    expect(checkProfile(draft())).toEqual({
      ok: true,
      profile: { displayName: "Rosa Rookie", rating: null, ratingSource: null, ratingHidden: false },
    });
  });

  it("keeps the switch as the player set it", () => {
    expect(checkProfile(draft({ hidden: true }))).toMatchObject({ ok: true, profile: { ratingHidden: true } });
    // A blank outside rating does not turn it off: a player with none can still hide the club's.
    expect(checkProfile(draft({ hidden: true, rating: "" }))).toMatchObject({ ok: true, profile: { rating: null, ratingHidden: true } });
  });

  it("carries the calendar emails' switch only where it was read", () => {
    expect(checkProfile(draft({ emails: false }))).toMatchObject({ ok: true, profile: { calendarEmails: false } });
    const checked = checkProfile(draft());
    expect(checked.ok && checked.profile).not.toHaveProperty("calendarEmails");
    const profile = { displayName: "Rosa Rookie", rating: null, ratingSource: null, ratingHidden: false };
    expect(draftFrom({ ...profile, calendarEmails: false }, "u1")).toMatchObject({ emails: false });
    expect(draftFrom(profile, "u1")).not.toHaveProperty("emails");
  });

  it("trims the name and closes up runs of spaces", () => {
    const checked = checkProfile(draft({ name: "  Rosa   Rookie " }));
    expect(checked).toMatchObject({ ok: true, profile: { displayName: "Rosa Rookie" } });
  });

  it.each(["", " ", "R", " R ", "x".repeat(41)])("refuses the name %j", (name) => {
    expect(checkProfile(draft({ name }))).toEqual({ ok: false, problems: { name: "name-length" } });
  });

  it.each(["\u200B\u200B\u200B", "\u3164\u3164", "\u00A0\u00A0", "\u200BR\u200B"])(
    "refuses a name that shows fewer than two characters, %j, as too short",
    (name) => {
      expect(checkProfile(draft({ name }))).toEqual({ ok: false, problems: { name: "name-length" } });
    },
  );

  it.each(["Zo\u00EB", "\u674E\u5C0F", "Nasr\u200Cin", "D'Arcy"])("accepts %j", (name) => {
    expect(checkProfile(draft({ name }))).toMatchObject({ ok: true, profile: { displayName: name } });
  });

  it.each(["Bo", "x".repeat(40)])("accepts a name at the edge of the range: %j", (name) => {
    expect(checkProfile(draft({ name })).ok).toBe(true);
  });

  // Counted as the database's length check counts, by code point, as in
  // supabase/tests/39_a_sign_in_name_that_does_not_fit_is_made_to_fit.sql.
  describe("counts a name's characters as the database does", () => {
    const grin = String.fromCodePoint(0x1f600);
    const pawn = String.fromCodePoint(0x265f);
    const acute = String.fromCodePoint(0x301);
    const li = String.fromCodePoint(0x674e, 0x5c0f, 0x9f8d, 0x5973);

    it.each([
      ["40 emoji, 80 UTF-16 units", grin.repeat(40)],
      ["40 CJK characters", li.repeat(10)],
      ["20 letters with combining accents, 40 code points", `a${acute}`.repeat(20)],
      ["a name the database cut from 21 words of emoji, 38 code points", Array(13).fill(pawn + grin).join(" ")],
    ])("accepts %s", (_, name) => {
      expect(checkProfile(draft({ name }))).toMatchObject({ ok: true, profile: { displayName: name } });
    });

    it.each([
      ["41 emoji", grin.repeat(41)],
      ["41 CJK characters", li.repeat(10) + li[0]],
      ["41 code points of letters and combining accents", `a${acute}`.repeat(20) + "a"],
    ])("refuses %s", (_, name) => {
      expect(checkProfile(draft({ name }))).toEqual({ ok: false, problems: { name: "name-length" } });
    });
  });

  it("accepts a rating with its source", () => {
    expect(checkProfile(draft({ rating: " 1432 ", source: "lichess_rapid" }))).toEqual({
      ok: true,
      profile: { displayName: "Rosa Rookie", rating: 1432, ratingSource: "lichess_rapid", ratingHidden: false },
    });
  });

  it.each(["100", "3000"])("accepts a rating at the edge of the range: %s", (rating) => {
    expect(checkProfile(draft({ rating, source: "uscf" })).ok).toBe(true);
  });

  it.each(["99", "3001", "0", "-1200", "1200.5", "12e2", "abc", "1 200"])("refuses the rating %j", (rating) => {
    expect(checkProfile(draft({ rating, source: "uscf" }))).toEqual({
      ok: false,
      problems: { rating: "rating-range" },
    });
  });

  it("asks where a rating is from", () => {
    expect(checkProfile(draft({ rating: "1432" }))).toEqual({ ok: false, problems: { source: "source-missing" } });
  });

  it("drops the source when there is no rating, so the database's both-or-neither rule holds", () => {
    expect(checkProfile(draft({ rating: "  ", source: "chesscom_rapid" }))).toEqual({
      ok: true,
      profile: { displayName: "Rosa Rookie", rating: null, ratingSource: null, ratingHidden: false },
    });
  });

  it("reports every problem at once", () => {
    expect(checkProfile(draft({ name: "", rating: "9" }))).toEqual({
      ok: false,
      problems: { name: "name-length", rating: "rating-range" },
    });
  });

  it("stays inside what the database accepts: names of 1 to 60, ratings of 100 to 3000", () => {
    const checked = checkProfile(draft({ name: "x".repeat(40), rating: "3000", source: "other" }));
    expect(checked.ok && checked.profile.displayName.length <= 60 && (checked.profile.rating ?? 0) <= 3000).toBe(true);
  });
});

describe("draftFrom", () => {
  const id = "0c875af8-1111-4222-8333-444455556666";

  it("fills the form from a saved profile", () => {
    expect(draftFrom({ displayName: "Rosa Rookie", rating: 1432, ratingSource: "uscf", ratingHidden: false }, id)).toEqual({
      name: "Rosa Rookie",
      rating: "1432",
      source: "uscf",
      hidden: false,
    });
  });

  it("fills the switch from a hidden rating", () => {
    expect(draftFrom({ displayName: "Rosa Rookie", rating: null, ratingSource: null, ratingHidden: true }, id)).toMatchObject({
      hidden: true,
    });
  });

  it("leaves the name empty when it is still the made-up one", () => {
    expect(draftFrom({ displayName: "Player 0c875af8", rating: null, ratingSource: null, ratingHidden: false }, id)).toEqual({
      name: "",
      rating: "",
      source: "",
      hidden: false,
    });
  });
});

describe("needsProfile", () => {
  const id = "0c875af8-1111-4222-8333-444455556666";

  it("is true for a new account that arrived with a name, until the player saves the profile", () => {
    expect(needsProfile({ displayName: "Gina Okafor", confirmed: false }, id)).toBe(true);
    expect(needsProfile({ displayName: "Gina Okafor", confirmed: true }, id)).toBe(false);
  });

  it("is true for anyone still on the made-up name, whatever else the profile says", () => {
    expect(needsProfile({ displayName: "Player 0c875af8", confirmed: false }, id)).toBe(true);
    expect(needsProfile({ displayName: "Player 0c875af8", confirmed: true }, id)).toBe(true);
  });
});

describe("the club rating", () => {
  it("writes a change with its sign, and a minus sign rather than a hyphen", () => {
    expect([formatChange(18), formatChange(-7), formatChange(0)]).toEqual(["+18", "−7", "0"]);
  });

  it("says a change in words", () => {
    expect([changeInWords(18), changeInWords(-7), changeInWords(0)]).toEqual(["went up 18", "went down 7", "didn't move"]);
  });
});

describe("what tonight did to the rating", () => {
  /** Swiss night 3 started at 7 PM in Rookwood on 19 November. */
  const tonight = { id: "e3", startsAt: "2026-11-20T00:00:00Z" };
  const lastWeek = { id: "e2", startsAt: "2026-11-13T00:00:00Z" };
  const games = [
    { before: 1190, after: 1200, night: lastWeek },
    { before: 1200, after: 1222, night: tonight },
    { before: 1222, after: 1216, night: tonight },
    { before: 1216, after: 1238, night: tonight },
  ];
  const at = (iso: string) => new Date(iso);

  it("adds up the latest night's games, and only those", () => {
    expect(tonightChange(games, at("2026-11-20T03:30:00Z"))).toBe(38);
    expect(tonightChange(games.slice(0, 3), at("2026-11-20T03:30:00Z"))).toBe(16);
  });

  it("counts while the night is tonight's, as the home screen does: for 6 hours from its start", () => {
    expect(tonightChange(games, at("2026-11-20T05:59:59Z"))).toBe(38);
    expect(tonightChange(games, at("2026-11-20T06:00:00Z"))).toBeNull();
    // A night played before the start time it was given is still tonight's.
    expect(tonightChange(games, at("2026-11-19T23:00:00Z"))).toBe(38);
  });

  it("is nothing before the first rated game, or when tonight left the rating where it was", () => {
    expect(tonightChange([], at("2026-11-20T03:30:00Z"))).toBeNull();
    const evened = [
      { before: 1200, after: 1210, night: tonight },
      { before: 1210, after: 1200, night: tonight },
    ];
    expect(tonightChange(evened, at("2026-11-20T03:30:00Z"))).toBeNull();
  });

  it("goes down as well as up", () => {
    expect(tonightChange([{ before: 1230, after: 1223, night: tonight }], at("2026-11-20T03:30:00Z"))).toBe(-7);
  });
});
