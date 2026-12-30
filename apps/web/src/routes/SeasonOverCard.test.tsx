// The card on Home that points to a season's trophies until this device has watched the reveal.
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue } from "../auth/auth";
import { rememberWatched, type AwardedSeason, type TrophyStore } from "../trophies/trophies";
import { SeasonOverCard } from "./SeasonOverCard";

const auth: AuthValue = {
  state: {
    status: "signed-in",
    session: { user: { id: "u-ellie", email: "ellie.park@example.com" }, profile: { displayName: "Ellie Park", confirmed: true }, roles: ["player"] },
  },
  refresh: () => Promise.resolve(),
  signOut: () => Promise.resolve(),
};
const NOW = new Date("2026-11-02T18:00:00Z");
const AUTUMN: AwardedSeason = { seasonId: "autumn", name: "Autumn season", awardedAt: "2026-11-01T02:00:00Z" };

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

function show(latest: () => Promise<AwardedSeason | null>, storage = fakeStorage(), now = NOW) {
  const trophies = { loadLatestAwarded: latest } as unknown as TrophyStore;
  return render(
    <MemoryRouter>
      <AuthContext.Provider value={auth}>
        <SeasonOverCard trophies={trophies} storage={storage} now={() => now} />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

const settle = () => act(async () => void (await Promise.resolve()));

afterEach(cleanup);

describe("the card on Home for a season that is over", () => {
  it("says the season is over and links to its page", async () => {
    show(() => Promise.resolve(AUTUMN));
    expect(await screen.findByText("Autumn season is over. See who won.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See who won" })).toHaveAttribute("href", "/season/autumn");
  });

  it("is gone once this device has watched the reveal", async () => {
    const storage = fakeStorage();
    rememberWatched(storage, "autumn");
    show(() => Promise.resolve(AUTUMN), storage);
    await settle();
    expect(document.body.textContent).toBe("");
  });

  it("shows nothing with no season awarded, a month after the award, or when the read fails", async () => {
    show(() => Promise.resolve(null));
    await settle();
    expect(document.body.textContent).toBe("");
    cleanup();

    show(() => Promise.resolve(AUTUMN), fakeStorage(), new Date("2026-12-05T18:00:00Z"));
    await settle();
    expect(document.body.textContent).toBe("");
    cleanup();

    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    show(() => Promise.reject(new Error("offline")));
    await settle();
    expect(document.body.textContent).toBe("");
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });

  it("shows nothing in a build with no backend", () => {
    render(
      <MemoryRouter>
        <AuthContext.Provider value={auth}>
          <SeasonOverCard trophies={null} storage={null} />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    expect(document.body.textContent).toBe("");
  });
});
