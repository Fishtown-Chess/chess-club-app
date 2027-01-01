import { describe, expect, it } from "vitest";
import { seasonAwards, seasonPodium, type AwardGame } from "./season-awards.ts";

describe("seasonPodium", () => {
  // The table of supabase/tests/94_trophies_for_a_seasons_top_three.sql.
  const table = [
    { id: "eve", points: 0, meetups: 1 },
    { id: "di", points: 24, meetups: 2 },
    { id: "cy", points: 24, meetups: 3 },
    { id: "bo", points: 30, meetups: 3 },
    { id: "ana", points: 30, meetups: 3 },
  ];

  it("shares a place between players level on points and meetups, and skips the next", () => {
    expect(seasonPodium(table)).toEqual([
      { id: "ana", points: 30, meetups: 3, place: 1 },
      { id: "bo", points: 30, meetups: 3, place: 1 },
      { id: "cy", points: 24, meetups: 3, place: 3 },
    ]);
  });

  it("puts the more meetups played first between two level on points", () => {
    expect(seasonPodium(table.filter((row) => row.id === "cy" || row.id === "di")).map((row) => [row.id, row.place])).toEqual([
      ["cy", 1],
      ["di", 2],
    ]);
  });

  it("awards as many as a small season has, and nobody who scored nothing", () => {
    expect(seasonPodium([{ id: "di", points: 12, meetups: 1 }, { id: "eve", points: 8, meetups: 1 }]).map((row) => row.place)).toEqual([1, 2]);
    expect(seasonPodium([{ id: "eve", points: 0, meetups: 1 }])).toEqual([]);
    expect(seasonPodium([])).toEqual([]);
  });

  it("gives every player level on third a bronze", () => {
    const rows = ["a", "b", "c", "d", "e"].map((id, index) => ({ id, points: index < 2 ? 30 - index : 10, meetups: 2 }));
    expect(seasonPodium(rows).map((row) => [row.id, row.place])).toEqual([
      ["a", 1],
      ["b", 2],
      ["c", 3],
      ["d", 3],
      ["e", 3],
    ]);
  });
});

describe("seasonAwards", () => {
  const games = (white: string, black: string, result: AwardGame["result"], count: number): AwardGame[] =>
    Array.from({ length: count }, () => ({ white, black, result }));

  // The season of supabase/tests/95_the_season_awards.sql.
  const season = [
    ...games("ana", "bo", "1-0", 2),
    ...games("bo", "ana", "1-0", 2),
    ...games("ana", "bo", "1/2-1/2", 1),
    ...games("cy", "di", "1-0", 3),
    ...games("cy", "di", "0-1", 2),
    ...games("ana", "cy", "1-0", 3),
    ...games("di", "ana", "0-1", 7),
    ...games("bo", "eve", "1-0", 10),
    ...games("eve", "fay", "1/2-1/2", 6),
    ...games("fay", "gus", "1-0", 5),
    ...games("fay", "gus", "0-1", 5),
  ];
  const meetups = [
    { id: "ana", meetups: 3 },
    { id: "gus", meetups: 3 },
    { id: "bo", meetups: 2 },
    { id: "cy", meetups: 2 },
  ];
  const ratings = [
    { id: "ana", from: 1000, to: 1100 },
    { id: "bo", from: 2000, to: 2150 },
    { id: "eve", from: 500, to: 480 },
    { id: "fay", from: 400, to: 800 },
    { id: "cy", from: 600, to: 1200 },
  ];
  const unnamed = new Set(["gus"]);

  it("names one winner of each", () => {
    expect(seasonAwards({ games: season, meetups, ratings, unnamed, hidden: new Set(["fay"]) })).toEqual({
      // By share, not points: a hidden rating, a fall and fewer than fifteen games are left out.
      ratingGain: [{ id: "ana", from: 1000, to: 1100, games: 15 }],
      // A banned player is left out.
      meetups: [{ id: "ana", meetups: 3 }],
      // A hidden rating is left out.
      games: [{ id: "eve", games: 16 }],
      // Of two pairs with as many games the closer one; never a pair with a banned player; draws alone decide nothing.
      nemesis: [{ one: { id: "ana", wins: 2 }, other: { id: "bo", wins: 2 }, games: 5 }],
    });
  });

  it("shares an award between players level on it", () => {
    const tied = seasonAwards({
      // One of Cy's wins over Di was a draw.
      games: [...season.filter((game) => !(game.white === "cy" && game.black === "di" && game.result === "1-0")), ...games("cy", "di", "1-0", 2), ...games("cy", "di", "1/2-1/2", 1)],
      meetups: meetups.map((row) => (row.id === "bo" ? { ...row, meetups: 3 } : row)),
      ratings: ratings.map((row) => (row.id === "eve" ? { ...row, to: 550 } : row.id === "fay" ? { ...row, to: 404 } : row)),
      unnamed,
    });
    expect(tied.ratingGain).toEqual([
      { id: "ana", from: 1000, to: 1100, games: 15 },
      { id: "eve", from: 500, to: 550, games: 16 },
    ]);
    expect(tied.meetups).toEqual([
      { id: "ana", meetups: 3 },
      { id: "bo", meetups: 3 },
    ]);
    expect(tied.games).toEqual([
      { id: "eve", games: 16 },
      { id: "fay", games: 16 },
    ]);
    expect(tied.nemesis).toEqual([
      { one: { id: "ana", wins: 2 }, other: { id: "bo", wins: 2 }, games: 5 },
      { one: { id: "cy", wins: 2 }, other: { id: "di", wins: 2 }, games: 5 },
    ]);
  });

  it("gives no award nobody qualifies for", () => {
    expect(seasonAwards({ games: games("di", "nia", "1/2-1/2", 1), meetups: [{ id: "di", meetups: 0 }], ratings: [{ id: "di", from: 700, to: 705 }] })).toEqual({
      ratingGain: [],
      meetups: [],
      games: [
        { id: "di", games: 1 },
        { id: "nia", games: 1 },
      ],
      nemesis: [],
    });
    expect(seasonAwards({ games: [], meetups: [], ratings: [{ id: "ana", from: 0, to: 10 }, { id: "bo", from: 900, to: 950 }] })).toEqual({
      ratingGain: [],
      meetups: [],
      games: [],
      nemesis: [],
    });
  });

  it("leaves a pair out when either player is not named, and orders pairs that share a player", () => {
    const three = [...games("ana", "bo", "1-0", 2), ...games("ana", "bo", "0-1", 2), ...games("cy", "ana", "1-0", 2), ...games("ana", "cy", "1-0", 2)];
    expect(seasonAwards({ games: three, meetups: [], ratings: [] }).nemesis).toEqual([
      { one: { id: "ana", wins: 2 }, other: { id: "bo", wins: 2 }, games: 4 },
      { one: { id: "ana", wins: 2 }, other: { id: "cy", wins: 2 }, games: 4 },
    ]);
    expect(seasonAwards({ games: three, meetups: [], ratings: [], unnamed: new Set(["ana"]) }).nemesis).toEqual([]);
    expect(seasonAwards({ games: three, meetups: [], ratings: [], unnamed: new Set(["bo"]) }).nemesis).toEqual([
      { one: { id: "ana", wins: 2 }, other: { id: "cy", wins: 2 }, games: 4 },
    ]);
  });
});
