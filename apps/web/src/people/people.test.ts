import { describeChange, findPeople, firstName, groupByRole, onlyRoleChanges, roleAction, roleQuestion, type ClubPerson, type RoleChange } from "./people";

const people: ClubPerson[] = [
  { userId: "u3", displayName: "Sofia Marchetti", role: "player" },
  { userId: "u1", displayName: "Marcus Bell", role: "admin" },
  { userId: "u2", displayName: "Priya Raman", role: "organizer" },
  { userId: "u4", displayName: "José Ortiz", role: "player" },
];

const change = (from: RoleChange["from"], to: RoleChange["to"]): RoleChange => ({
  id: 1,
  at: "2026-11-14T20:00:00Z",
  by: { userId: "u1", displayName: "Marcus Bell" },
  who: { userId: "u3", displayName: "Sofia Marchetti" },
  from,
  to,
});

describe("roleAction", () => {
  it("offers organizer to a player and takes it from an organizer", () => {
    expect(roleAction({ role: "player" })).toBe("grant");
    expect(roleAction({ role: "organizer" })).toBe("revoke");
  });

  it("leaves an admin alone: admins are made and unmade in the database", () => {
    expect(roleAction({ role: "admin" })).toBeNull();
  });
});

describe("groupByRole", () => {
  it("puts the admins, then the organizers, before the players, each in the order given", () => {
    const { running, players } = groupByRole(findPeople([...people, { userId: "u5", displayName: "Anika Brooks", role: "organizer" }], ""));
    expect(running.map((p) => p.displayName)).toEqual(["Marcus Bell", "Anika Brooks", "Priya Raman"]);
    expect(players.map((p) => p.displayName)).toEqual(["José Ortiz", "Sofia Marchetti"]);
  });
});

describe("findPeople", () => {
  it("keeps everyone, by name, for an empty search", () => {
    expect(findPeople(people, "  ").map((p) => p.displayName)).toEqual(["José Ortiz", "Marcus Bell", "Priya Raman", "Sofia Marchetti"]);
  });

  it("finds part of a name, whatever the case and accents", () => {
    expect(findPeople(people, "RAM").map((p) => p.userId)).toEqual(["u2"]);
    expect(findPeople(people, "jose").map((p) => p.userId)).toEqual(["u4"]);
    expect(findPeople(people, "marcus  bell").map((p) => p.userId)).toEqual(["u1"]);
  });

  it("finds nobody for a name nobody has", () => {
    expect(findPeople(people, "Liam")).toEqual([]);
  });
});

describe("roleQuestion", () => {
  it("asks before making a player an organizer, says what it lets them do, and that it can be taken back", () => {
    expect(roleQuestion({ userId: "u9", displayName: "Jo Kim", role: "player" })).toEqual({
      ask: "Make Jo Kim an organizer?",
      says: "Jo will be able to check people in, pair rounds, settle results and close meetups. You can take it back here at any time.",
      yes: "Make organizer",
    });
  });

  it("asks before taking organizer away, and says it can be given again", () => {
    expect(roleQuestion({ userId: "u2", displayName: "Priya Raman", role: "organizer" })).toEqual({
      ask: "Remove Priya Raman as an organizer?",
      says: "Priya won't be able to check people in, pair rounds, settle results or close meetups any more. You can make Priya an organizer again here at any time.",
      yes: "Remove organizer",
    });
  });

  it("asks nothing about an admin", () => {
    expect(roleQuestion({ userId: "u1", displayName: "Marcus Bell", role: "admin" })).toBeNull();
  });
});

describe("firstName", () => {
  it("is the first word of the name, or the whole name when it is one word", () => {
    expect(firstName("Jo Kim")).toBe("Jo");
    expect(firstName("  Ana  María Silva ")).toBe("Ana");
    expect(firstName("Prince")).toBe("Prince");
    expect(firstName("يوسف الخطيب")).toBe("يوسف");
  });
});

describe("describeChange", () => {
  it("says who made whom an organizer, and who took it away", () => {
    expect(describeChange(change("player", "organizer"))).toBe("Marcus Bell made Sofia Marchetti an organizer.");
    expect(describeChange(change("organizer", "player"))).toBe("Marcus Bell took organizer away from Sofia Marchetti.");
  });

  it("describes changes made in the database too", () => {
    expect(describeChange(change("player", "admin"))).toBe("Marcus Bell made Sofia Marchetti an admin.");
    expect(describeChange(change("admin", "player"))).toBe("Marcus Bell made Sofia Marchetti a player.");
    expect(describeChange(change(null, "player"))).toBe("Marcus Bell made Sofia Marchetti a player.");
    expect(describeChange(change("organizer", null))).toBe("Marcus Bell removed Sofia Marchetti's role.");
  });
});

describe("onlyRoleChanges", () => {
  it("drops rows where the role did not move", () => {
    const moved = change("player", "organizer");
    expect(onlyRoleChanges([moved, change("organizer", "organizer")])).toEqual([moved]);
  });
});
