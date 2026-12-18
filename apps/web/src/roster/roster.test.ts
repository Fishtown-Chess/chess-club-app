// The roster's rules: the order, the count and what a row says of a rating.
import { anyUnrated, byName, byRating, HIDDEN, inOrder, memberCount, onRoster, orderOf, ratingCell, rosterPath, type RosterMember } from "./roster";

const member = (userId: string, displayName: string, rating: number | null = 400, ratingHidden = false): RosterMember => ({
  userId,
  displayName,
  rating,
  ratingHidden,
});

describe("the roster's order", () => {
  it("is by name, whatever the capitals and accents", () => {
    const members = [member("u4", "Zed Young"), member("u3", "élise Moreau"), member("u2", "ada park"), member("u1", "Bo Li"), member("u5", "Elise Abbott")];
    expect(byName(members).map((m) => m.displayName)).toEqual(["ada park", "Bo Li", "Elise Abbott", "élise Moreau", "Zed Young"]);
  });

  it("keeps two people with one name in a steady order, and leaves what it was given as it was", () => {
    const members = [member("u9", "Sam Lee"), member("u2", "Sam Lee")];
    expect(byName(members).map((m) => m.userId)).toEqual(["u2", "u9"]);
    expect(members.map((m) => m.userId)).toEqual(["u9", "u2"]);
  });
});

describe("the roster by rating", () => {
  const club = [
    member("u1", "Bo Li", 1210),
    member("u2", "Ada Park", 1490),
    member("u3", "Cy Moss", null, true),
    member("u4", "Zed Young", 1210),
    member("u5", "Di Novak", null),
    member("u6", "Abe Stone", null, true),
  ];

  it("is the highest first, and two on one rating by name", () => {
    expect(byRating(club).slice(0, 3).map((m) => m.displayName)).toEqual(["Ada Park", "Bo Li", "Zed Young"]);
  });

  it("puts whoever has no rating showing after the numbers, by name, hidden or not there yet alike", () => {
    expect(byRating(club).slice(3).map((m) => m.displayName)).toEqual(["Abe Stone", "Cy Moss", "Di Novak"]);
  });

  it("leaves what it was given as it was", () => {
    byRating(club);
    expect(club[0]!.displayName).toBe("Bo Li");
  });

  it("is one of the two orders the roster can be in", () => {
    expect(inOrder(club, "rating")).toEqual(byRating(club));
    expect(inOrder(club, "name")).toEqual(byName(club));
  });

  it("knows whether anyone has no rating showing, for the line that explains the end of the list", () => {
    expect(anyUnrated(club)).toBe(true);
    expect(anyUnrated([member("u1", "Bo Li", 1210)])).toBe(false);
    expect(anyUnrated([member("u1", "Bo Li", null)])).toBe(true);
  });
});

describe("the order in the address", () => {
  it("is by rating only when the address says so, and by name otherwise", () => {
    expect(orderOf("?by=rating")).toBe("rating");
    expect(orderOf("")).toBe("name");
    expect(orderOf("?by=name")).toBe("name");
    expect(orderOf("?by=elo")).toBe("name");
    expect(orderOf("?player=u1")).toBe("name");
  });

  it("is in the roster's address for rating, and not for name", () => {
    expect(rosterPath("name")).toBe("/roster");
    expect(rosterPath("rating")).toBe("/roster?by=rating");
    expect(orderOf(new URL(rosterPath("rating"), "https://club.example").search)).toBe("rating");
  });
});

describe("the roster's count", () => {
  it("is in words", () => {
    expect(memberCount(1)).toBe("1 member");
    expect(memberCount(40)).toBe("40 members");
  });
});

describe("a rating on the roster", () => {
  it("is never the number once its player hid it, though the database gives it to the player and staff", () => {
    expect(onRoster(1210, true)).toEqual({ rating: null, ratingHidden: true });
    expect(onRoster(null, true)).toEqual({ rating: null, ratingHidden: true });
    expect(onRoster(1210, false)).toEqual({ rating: 1210, ratingHidden: false });
  });

  it("shows as the number, and is read out as a rating", () => {
    expect(ratingCell(member("u1", "Bo Li", 1210))).toEqual({ shown: "1210", said: "rated 1210", hidden: false });
  });

  it("says it is hidden in place of the number", () => {
    expect(ratingCell(member("u1", "Bo Li", null, true))).toEqual({ shown: HIDDEN, said: "rating hidden", hidden: true });
  });

  it("says nothing for a member with no rating yet", () => {
    expect(ratingCell(member("u1", "Bo Li", null))).toBeNull();
  });
});
