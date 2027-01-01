// A season's trophies and awards on its page: the organizer's button and the sheet that asks
// first, the reveal with skip and watch again, its still version under reduced motion, and the
// awards underneath.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AuthContext, type AuthValue, type Session } from "../auth/auth";
import type { Role } from "../auth/roles";
import type { SeasonTable } from "../events/season";
import type { LeagueStore } from "../leagues/leagues";
import { AwardRefused, hasWatched, NOT_AWARDED, REVEAL_AT, type SeasonHonours as Honours, type Trophy, type TrophyStore } from "../trophies/trophies";
import { SeasonHonours } from "./SeasonHonours";

const ME = "u-priya";
const authAs = (roles: Role[]): AuthValue => {
  const session: Session = { user: { id: ME, email: "priya.raman@example.com" }, profile: { displayName: "Priya Raman", confirmed: true }, roles };
  return { state: { status: "signed-in", session }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() };
};

// Rookwood is on New York's clock: Sunday 1 November 2026 there, the day after the season's last.
const NOW = new Date("2026-11-01T17:00:00Z");
const table: SeasonTable = {
  season: { id: "autumn", name: "Autumn season", startsOn: "2026-09-05", endsOn: "2026-10-31", scoringRule: "per_game", leagueId: "club" },
  standings: ["Ana Quinn", "Bo Li", "Cy Park", "Di Novak"].map((displayName, index) => ({
    userId: `u-${index}`,
    displayName,
    points: 124 - index * 14,
    nightsPlayed: 8,
    wins: 0,
    draws: 0,
    losses: 0,
    rating: null,
    nights: [],
  })),
  openNights: [],
};
const PODIUM: Trophy[] = [
  { userId: "u-0", displayName: "Ana Quinn", place: 1, points: 124, nightsPlayed: 8 },
  { userId: "u-1", displayName: "Bo Li", place: 2, points: 110, nightsPlayed: 8 },
  { userId: "u-2", displayName: "Cy Park", place: 3, points: 96, nightsPlayed: 8 },
];
const AWARDED: Honours = {
  awardedAt: "2026-11-01T02:00:00Z",
  trophies: PODIUM,
  awards: [
    { award: "rating_gain", userId: "u-3", displayName: "Di Novak", from: 1000, to: 1100, games: 18 },
    { award: "meetups", userId: "u-0", displayName: "Ana Quinn", meetups: 8 },
    {
      award: "nemesis",
      pair: [
        { userId: "u-1", displayName: "Bo Li", wins: 2 },
        { userId: "u-2", displayName: "Cy Park", wins: 2 },
      ],
      games: 5,
    },
  ],
};

function trophyStore(overrides: Partial<TrophyStore> = {}): TrophyStore {
  return {
    loadHonours: () => Promise.resolve(NOT_AWARDED),
    loadPodium: () => Promise.resolve(PODIUM),
    loadAwardsDue: () => Promise.resolve(AWARDED.awards),
    award: () => Promise.resolve(),
    loadPlayerHonours: () => Promise.resolve({ trophies: [], awards: [] }),
    loadLatestAwarded: () => Promise.resolve(null),
    ...overrides,
  };
}

const leagues = (run: string[]) => ({ loadLeaguesIRun: () => Promise.resolve(run) }) as unknown as LeagueStore;

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

interface Shown {
  roles?: Role[];
  run?: string[];
  seasonTable?: SeasonTable;
  motion?: boolean;
  storage?: ReturnType<typeof fakeStorage>;
}

function show(store: TrophyStore | null, { roles = ["player"], run = [], seasonTable = table, motion = true, storage = fakeStorage() }: Shown = {}) {
  const view = render(
    <AuthContext.Provider value={authAs(roles)}>
      <SeasonHonours trophies={store} leagues={leagues(run)} table={seasonTable} now={() => NOW} storage={storage} motion={motion} />
    </AuthContext.Provider>,
  );
  return { ...view, storage };
}

/** Lets the reads that are out come back. */
const settle = () => act(async () => void (await Promise.resolve()));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Award the trophies", () => {
  it("is offered to an organizer of the season's league once it is over, and to nobody else", async () => {
    show(trophyStore(), { roles: ["organizer"], run: ["club"] });
    expect(await screen.findByRole("button", { name: "Award the trophies" })).toBeInTheDocument();
    expect(screen.getByText(/Autumn season is over\./)).toBeInTheDocument();
    cleanup();

    show(trophyStore(), { roles: ["organizer"], run: ["another-league"] });
    await settle();
    expect(screen.queryByRole("button", { name: "Award the trophies" })).toBeNull();
    cleanup();

    show(trophyStore());
    await settle();
    expect(document.body.textContent).toBe("");
    cleanup();

    // An admin runs every league without being listed.
    show(trophyStore(), { roles: ["admin"] });
    expect(await screen.findByRole("button", { name: "Award the trophies" })).toBeInTheDocument();
  });

  it("is not offered while a meetup of the season is open, or in a build with no backend", async () => {
    show(trophyStore(), { roles: ["admin"], seasonTable: { ...table, openNights: [{ id: "e", name: "Night 8", startsAt: "2026-10-31T23:00:00Z", paired: true }] } });
    await settle();
    expect(screen.queryByRole("button", { name: "Award the trophies" })).toBeNull();
    cleanup();
    show(null, { roles: ["admin"] });
    await settle();
    expect(document.body.textContent).toBe("");
  });

  it("asks first in a sheet, with who gets which, and awards on the second tap", async () => {
    let awarded = false;
    const award = vi.fn(() => {
      awarded = true;
      return Promise.resolve();
    });
    show(trophyStore({ award, loadHonours: () => Promise.resolve(awarded ? AWARDED : NOT_AWARDED) }), { roles: ["organizer"], run: ["club"], motion: false });
    fireEvent.click(await screen.findByRole("button", { name: "Award the trophies" }));

    const sheet = screen.getByRole("alertdialog", { name: "Award the trophies?" });
    // Until the database has said who gets which, there is nothing to agree to.
    expect(within(sheet).getByRole("button", { name: "Award the trophies" })).toBeDisabled();
    expect(await within(sheet).findByText("Gold: Ana Quinn, 124 pts")).toBeInTheDocument();
    expect(within(sheet).getByText("Silver: Bo Li, 110 pts")).toBeInTheDocument();
    expect(within(sheet).getByText("Bronze: Cy Park, 96 pts")).toBeInTheDocument();
    // The four awards too, in the page's words: they are written in the same tap.
    expect(within(sheet).getAllByRole("term").map((term) => term.textContent)).toEqual([
      "Highest rating gain",
      "Most meetups attended",
      "Most rated games",
      "Arch nemesis",
    ]);
    expect(within(sheet).getByText("Di Novak, up 10%: 1000 to 1100 over 18 rated games")).toBeInTheDocument();
    expect(within(sheet).getByText("Ana Quinn, 8 meetups")).toBeInTheDocument();
    expect(within(sheet).getByText("Bo Li and Cy Park, 2 wins each over 5 games")).toBeInTheDocument();
    // Nobody won the rated games here: the sheet says so plainly.
    expect(within(sheet).getByText("Nobody qualifies this season.")).toBeInTheDocument();
    expect(sheet).toHaveTextContent("They are written once");
    expect(award).not.toHaveBeenCalled();

    fireEvent.click(within(sheet).getByRole("button", { name: "Award the trophies" }));
    expect(award).toHaveBeenCalledExactlyOnceWith("autumn");
    // The sheet goes, and the page shows the trophies the database wrote.
    expect(await screen.findByRole("heading", { name: "Trophies" })).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByRole("button", { name: "Award the trophies" })).toBeNull();
  });

  it("waits for the awards as well as the podium before there is anything to agree to", async () => {
    let tell: (awards: typeof AWARDED.awards) => void = () => undefined;
    const loadAwardsDue = () => new Promise<typeof AWARDED.awards>((resolve) => (tell = resolve));
    show(trophyStore({ loadAwardsDue }), { roles: ["admin"] });
    fireEvent.click(await screen.findByRole("button", { name: "Award the trophies" }));
    const sheet = screen.getByRole("alertdialog");
    await settle();
    expect(within(sheet).getByText("Working out who gets which…")).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "Award the trophies" })).toBeDisabled();
    await act(async () => {
      tell([]);
      await Promise.resolve();
    });
    expect(within(sheet).getByText("Gold: Ana Quinn, 124 pts")).toBeInTheDocument();
    // A season that gives no award at all says so four times over, once under each name.
    expect(within(sheet).getAllByText("Nobody qualifies this season.")).toHaveLength(4);
    expect(within(sheet).getByRole("button", { name: "Award the trophies" })).toBeEnabled();
  });

  it("leaves without awarding on Not now", async () => {
    const award = vi.fn(() => Promise.resolve());
    show(trophyStore({ award }), { roles: ["admin"] });
    fireEvent.click(await screen.findByRole("button", { name: "Award the trophies" }));
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(award).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Award the trophies" })).toBeInTheDocument();
  });

  it("says what the database said when it refuses, and frees the button", async () => {
    const award = vi
      .fn<TrophyStore["award"]>()
      .mockRejectedValueOnce(new AwardRefused("meetup-not-closed"))
      .mockRejectedValueOnce(new Error("offline"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    show(trophyStore({ award }), { roles: ["admin"] });
    fireEvent.click(await screen.findByRole("button", { name: "Award the trophies" }));
    const sheet = screen.getByRole("alertdialog");
    await within(sheet).findByText("Gold: Ana Quinn, 124 pts");

    fireEvent.click(within(sheet).getByRole("button", { name: "Award the trophies" }));
    expect(await within(sheet).findByRole("alert")).toHaveTextContent("A meetup of this season is still open or a draft.");
    expect(within(sheet).getByRole("button", { name: "Award the trophies" })).toBeEnabled();

    fireEvent.click(within(sheet).getByRole("button", { name: "Award the trophies" }));
    await waitFor(() => expect(within(sheet).getByRole("alert")).toHaveTextContent("That didn't go through. Check your connection and try again."));
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });

  it("shows the trophies when someone else awarded them a moment before", async () => {
    let awarded = false;
    const award = vi.fn(() => {
      awarded = true;
      return Promise.reject(new AwardRefused("already"));
    });
    show(trophyStore({ award, loadHonours: () => Promise.resolve(awarded ? AWARDED : NOT_AWARDED) }), { roles: ["admin"], motion: false });
    fireEvent.click(await screen.findByRole("button", { name: "Award the trophies" }));
    await screen.findByText("Gold: Ana Quinn, 124 pts");
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Award the trophies" }));
    expect(await screen.findByRole("heading", { name: "Trophies" })).toBeInTheDocument();
  });
});

describe("the reveal", () => {
  const awardedStore = () => trophyStore({ loadHonours: () => Promise.resolve(AWARDED) });
  const waiting = () => Array.from(document.querySelectorAll(".podium-place.waiting")).map((place) => place.querySelector(".podium-name")!.textContent);
  const at = (step: string) => REVEAL_AT.find((entry) => entry.step === step)!.at;

  it("brings on bronze, then silver, then gold, then says the result once and remembers it was watched", async () => {
    vi.useFakeTimers();
    const { storage } = show(awardedStore());
    await settle();
    expect(screen.getByRole("heading", { name: "Trophies" })).toBeInTheDocument();
    expect(waiting()).toEqual(["Bo Li", "Ana Quinn", "Cy Park"]);
    expect(screen.queryByRole("status")).toBeNull();

    act(() => void vi.advanceTimersByTime(at("bronze")));
    expect(waiting()).toEqual(["Bo Li", "Ana Quinn"]);
    expect(document.querySelector(".podium-bronze")).toHaveClass("rising");
    act(() => void vi.advanceTimersByTime(at("silver") - at("bronze")));
    expect(waiting()).toEqual(["Ana Quinn"]);
    act(() => void vi.advanceTimersByTime(at("gold") - at("silver")));
    expect(waiting()).toEqual([]);
    expect(hasWatched(storage, "autumn")).toBe(false);

    act(() => void vi.advanceTimersByTime(at("together") - at("gold")));
    expect(screen.getByRole("status")).toHaveTextContent("First: Ana Quinn, 124 points. Second: Bo Li, 110 points. Third: Cy Park, 96 points.");
    expect(hasWatched(storage, "autumn")).toBe(true);
    // The drawing is for the eye: a screen reader has the sentence.
    expect(document.querySelector(".podium")).toHaveAttribute("aria-hidden", "true");
    expect(document.querySelector(".rising")).toBeNull();
  });

  it("goes straight to the end on Skip or a tap, and plays again on Watch again", async () => {
    vi.useFakeTimers();
    const { storage } = show(awardedStore());
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(waiting()).toEqual([]);
    expect(screen.getByRole("status")).toHaveTextContent("First: Ana Quinn");
    expect(hasWatched(storage, "autumn")).toBe(true);
    // Nothing left running to bring anything on later.
    act(() => void vi.advanceTimersByTime(10_000));
    expect(waiting()).toEqual([]);

    const again = screen.getByRole("button", { name: "Watch again" });
    fireEvent.click(again);
    expect(waiting()).toEqual(["Bo Li", "Ana Quinn", "Cy Park"]);
    // The same button, so the keyboard stays on it.
    expect(screen.getByRole("button", { name: "Skip" })).toBe(again);
    fireEvent.click(document.querySelector(".podium")!);
    expect(waiting()).toEqual([]);
    expect(screen.getByRole("button", { name: "Watch again" })).toBeInTheDocument();
  });

  it("does not play for a device that has watched it, and still offers Watch again", async () => {
    const storage = fakeStorage();
    storage.setItem("fscc-trophies-watched", JSON.stringify(["autumn"]));
    show(awardedStore(), { storage });
    expect(await screen.findByRole("button", { name: "Watch again" })).toBeInTheDocument();
    expect(waiting()).toEqual([]);
    // Plain words, not an announcement: nothing just happened.
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText("First: Ana Quinn, 124 points. Second: Bo Li, 110 points. Third: Cy Park, 96 points.")).toBeInTheDocument();
  });

  it("moves nothing under reduced motion: the three stand, with the same words, and it counts as watched", async () => {
    const { storage } = show(awardedStore(), { motion: false });
    expect(await screen.findByText("First: Ana Quinn, 124 points. Second: Bo Li, 110 points. Third: Cy Park, 96 points.")).toBeInTheDocument();
    expect(waiting()).toEqual([]);
    expect(document.querySelector(".rising")).toBeNull();
    expect(screen.queryByRole("button", { name: "Skip" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Watch again" })).toBeNull();
    expect(hasWatched(storage, "autumn")).toBe(true);
  });

  it("stands gold in the middle, with each player's points", async () => {
    show(awardedStore(), { motion: false });
    await screen.findByRole("heading", { name: "Trophies" });
    const places = Array.from(document.querySelectorAll(".podium-place"));
    expect(places.map((place) => place.className.match(/podium-(gold|silver|bronze)/)![1])).toEqual(["silver", "gold", "bronze"]);
    expect(places.map((place) => place.textContent)).toEqual(["Bo Li110 pts", "Ana Quinn124 pts", "Cy Park96 pts"]);
  });
});

describe("the season awards", () => {
  it("are listed under the trophies, each with who won it, and how they work behind a fold", async () => {
    show(trophyStore({ loadHonours: () => Promise.resolve(AWARDED) }), { motion: false });
    const awards = within(await screen.findByRole("region", { name: "Season awards" }));
    expect(awards.getAllByRole("term").map((term) => term.textContent)).toEqual(["Highest rating gain", "Most meetups attended", "Arch nemesis"]);
    expect(awards.getByText("Di Novak, up 10%: 1000 to 1100 over 18 rated games")).toBeInTheDocument();
    expect(awards.getByText("Ana Quinn, 8 meetups")).toBeInTheDocument();
    expect(awards.getByText("Bo Li and Cy Park, 2 wins each over 5 games")).toBeInTheDocument();
    expect(awards.getByText("How the awards work")).toBeInTheDocument();
    expect(awards.getByText(/at least 15 rated games/)).toBeInTheDocument();
  });

  it("are left off a season that gave none, and the whole section for a viewer the database shows no trophy", async () => {
    show(trophyStore({ loadHonours: () => Promise.resolve({ ...AWARDED, awards: [] }) }), { motion: false });
    await screen.findByRole("heading", { name: "Trophies" });
    expect(screen.queryByRole("region", { name: "Season awards" })).toBeNull();
    cleanup();
    show(trophyStore({ loadHonours: () => Promise.resolve({ ...AWARDED, trophies: [] }) }), { motion: false });
    await settle();
    expect(document.body.textContent).toBe("");
  });
});
