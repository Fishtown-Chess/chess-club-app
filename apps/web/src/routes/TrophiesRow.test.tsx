// A player's trophies and season awards on their card and their own profile.
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { PlayerHonours, TrophyStore } from "../trophies/trophies";
import { TrophiesRow } from "./TrophiesRow";

const ANA = "59000000-0000-4000-8000-000000000001";
const autumn = { id: "s-autumn", name: "Autumn season", startsOn: "2026-09-05", endsOn: "2026-10-31" };
const spring = { id: "s-spring", name: "Spring season", startsOn: "2026-03-07", endsOn: "2026-05-30" };

function show(honours: PlayerHonours | null) {
  const trophies = honours ? ({ loadPlayerHonours: () => Promise.resolve(honours) } as unknown as TrophyStore) : null;
  return render(
    <MemoryRouter>
      <TrophiesRow trophies={trophies} userId={ANA} />
    </MemoryRouter>,
  );
}

afterEach(cleanup);

describe("the trophies on a player's card", () => {
  it("lists each trophy with its metal and its season by name and dates, linking to that season's table with their row marked", async () => {
    show({
      trophies: [
        { season: autumn, place: 1 },
        { season: spring, place: 3 },
      ],
      awards: [{ season: autumn, award: "nemesis" }],
    });
    const section = within(await screen.findByRole("region", { name: "Trophies" }));
    const links = section.getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual([
      "Gold trophy · Autumn season September 5 to October 31, 2026",
      "Bronze trophy · Spring season March 7 to May 30, 2026",
    ]);
    expect(links[0]).toHaveAttribute("href", `/season/s-autumn?player=${ANA}`);
    // The drawing is in the trophy's metal; the words beside it say which it is.
    expect(links[0]!.querySelector("svg")).toHaveClass("trophy-gold");
    expect(links[1]!.querySelector("svg")).toHaveClass("trophy-bronze");

    const awards = within(screen.getByRole("region", { name: "Season awards" }));
    expect(awards.getByRole("link", { name: /Arch nemesis Autumn season/ })).toHaveAttribute("href", `/season/s-autumn?player=${ANA}`);
  });

  it("shows nothing extra on a card with none, or in a build with no backend", async () => {
    show({ trophies: [], awards: [] });
    await act(async () => void (await Promise.resolve()));
    expect(document.body.textContent).toBe("");
    cleanup();
    show(null);
    expect(document.body.textContent).toBe("");
  });
});
