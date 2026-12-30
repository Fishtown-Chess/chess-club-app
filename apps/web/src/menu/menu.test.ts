// Which rows the menu has, for whom, and which is the page the person is on.
import { menuRows, NOT_SAID, onProfile } from "./menu";

const rows = (roles: Parameters<typeof menuRows>[0]["roles"], pathname = "/", notOnList = false, hasBlog = false) =>
  menuRows({ roles, pathname, notOnList, hasBlog });
const current = (list: { name: string; current: boolean }[]) => list.filter((row) => row.current).map((row) => row.name);

describe("the menu's rows", () => {
  it("are Meetup, Season, Roster, Past meetups and Blog for a player, and nothing for running the club", () => {
    const { mine, running } = rows(["player"], "/", false, true);
    expect(mine.map((row) => [row.name, row.to])).toEqual([
      ["Meetup", "/"],
      ["Season", "/season"],
      ["Roster", "/roster"],
      ["Past meetups", "/nights"],
      ["Blog", "/blog"],
    ]);
    expect(running).toEqual([]);
  });

  it("have no Blog for a club that has written no post", () => {
    expect(rows(["player"]).mine.map((row) => row.name)).toEqual(["Meetup", "Season", "Roster", "Past meetups"]);
    expect(rows(["admin"], "/blog").mine.filter((row) => row.current)).toEqual([]);
  });

  it("add Organize for an organizer", () => {
    expect(rows(["organizer"]).running.map((row) => [row.name, row.to])).toEqual([["Organize", "/organize"]]);
  });

  it("add Organize and the admin's one tool for an admin", () => {
    expect(rows(["admin"]).running.map((row) => [row.name, row.to])).toEqual([
      ["Organize", "/organize"],
      ["People and roles", "/admin/people"],
    ]);
  });

  it("each say what is there", () => {
    const { mine, running } = rows(["admin"]);
    for (const row of [...mine, ...running]) expect(row.detail).not.toBe("");
  });
});

describe("the row for the page the person is on", () => {
  it.each([
    ["/", ["Meetup"]],
    ["/season", ["Season"]],
    ["/season/s1/ladder", ["Season"]],
    ["/roster", ["Roster"]],
    ["/nights", ["Past meetups"]],
    ["/nights/n1", ["Past meetups"]],
    ["/blog", ["Blog"]],
    ["/blog/our-first-meetup", ["Blog"]],
    ["/blogs", []],
    ["/me", []],
    ["/players/p1", []],
    ["/seasons", []],
  ])("on %s is %j", (pathname, names) => {
    expect(current(rows(["player"], pathname, false, true).mine)).toEqual(names);
  });

  it.each([
    ["/organize", ["Organize"]],
    ["/organize/nights/n1", ["Organize"]],
    ["/admin", ["People and roles"]],
    ["/admin/people", ["People and roles"]],
    ["/", []],
  ])("for staff on %s is %j", (pathname, names) => {
    expect(current(rows(["admin"], pathname).running)).toEqual(names);
  });

  it("is the profile's on /me alone", () => {
    expect(onProfile("/me")).toBe(true);
    expect(onProfile("/meetup")).toBe(false);
    expect(onProfile("/")).toBe(false);
  });
});

describe("a player who hasn't said whether they're coming", () => {
  it("has the dot on the Meetup row, which says why", () => {
    const meetup = rows(["player"], "/season", true).mine[0]!;
    expect(meetup).toMatchObject({ name: "Meetup", detail: NOT_SAID, waiting: true });
  });

  it("and nothing waiting once they have", () => {
    const { mine } = rows(["player"], "/season", false);
    expect(mine.some((row) => row.waiting)).toBe(false);
    expect(mine[0]!.detail).not.toBe(NOT_SAID);
  });
});
