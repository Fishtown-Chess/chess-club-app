import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { ProfileStore } from "../profile/profile";
import { YourGames } from "./YourGames";

// Only what the list of games reads. The list itself is GameHistory's, with its own tests.
const loadHistory = vi.fn(() => Promise.resolve({ games: [], total: 0, seasons: [] }));
const profiles = { loadHistory } as unknown as ProfileStore;

function show(store: ProfileStore | null = profiles) {
  return render(
    <MemoryRouter initialEntries={["/me/games"]}>
      <YourGames profiles={store} now={() => new Date("2026-11-24T20:00:00Z")} />
    </MemoryRouter>,
  );
}

describe("the player's games on their own page", () => {
  it("is headed Your games, leads back to the profile, and holds the list of games", async () => {
    show();
    expect(screen.getByRole("heading", { level: 1, name: "Your games" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Your profile" })).toHaveAttribute("href", "/me");
    // The list is the profile's own, with its heading kept for a screen reader and the keyboard.
    const list = await screen.findByRole("region", { name: "Your games" });
    expect(list).toHaveClass("game-history", "goes-wide");
    expect(loadHistory).toHaveBeenCalled();
  });

  it("shows nothing in a build with no backend", () => {
    const { container } = show(null);
    expect(container).toBeEmptyDOMElement();
  });
});
