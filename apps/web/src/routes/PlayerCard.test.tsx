import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { AuthContext, type AuthValue, type Session } from "../auth/auth";
import type { Role } from "../auth/roles";
import { CARD_PAGE_SIZE, recordOf, type CardGame, type CardGamesPage, type PlayerCard } from "../profile/card";
import type { ProfileStore } from "../profile/profile";
import { PlayerCardRoute } from "./PlayerCard";

const ME = "a0000000-0000-4000-8000-000000000020";
const ED = "a0000000-0000-4000-8000-000000000003";
const BO = "a0000000-0000-4000-8000-000000000004";
const NOW = new Date("2026-11-20T18:00:00Z");

const sessionOf = (roles: Role[] = ["player"], id = ME): Session => ({
  user: { id, email: "ellie.park@example.com" },
  profile: { displayName: "Ellie Park", confirmed: true },
  roles,
});

const night = (id: string, startsAt: string) => ({ id, name: `Swiss night ${id}`, startsAt });
const card: PlayerCard = {
  player: { userId: ED, displayName: "Eli Ruiz", removed: false },
  ratingHidden: false,
  rating: { rating: 1146, gamesPlayed: 6, provisional: true },
  nights: [
    { night: night("1", "2026-11-06T00:00:00Z"), rating: 1110 },
    { night: night("2", "2026-11-13T00:00:00Z"), rating: 1160 },
    { night: night("3", "2026-11-20T00:00:00Z"), rating: 1146 },
  ],
  record: recordOf([
    { colour: "white", opponent: BO, result: "1-0", change: 14 },
    { colour: "white", opponent: BO, result: "1-0", change: 12 },
    { colour: "black", opponent: BO, result: "1/2-1/2", change: -2 },
    { colour: "black", opponent: BO, result: "1-0", change: -10 },
    { colour: "white", opponent: null, result: "+/-", change: null },
  ]),
  seasons: [
    { season: { id: "s2", name: "Autumn season", startsOn: "2026-09-01" }, place: 3, points: 86, nightsPlayed: 6 },
    { season: { id: "s1", name: "Warm-up season", startsOn: "2026-06-01" }, place: 11, points: 20, nightsPlayed: 2 },
  ],
  gameCount: 120,
};

/** One of Eli's games: round `round` of night `nightId`, against Bo unless it is the bye. */
function game(index: number, part: Partial<CardGame> = {}): CardGame {
  return {
    gameId: `g${index}`,
    night: night(String(Math.floor(index / 5) + 1), "2026-11-13T00:00:00Z"),
    season: { id: "s2", name: "Autumn season" },
    round: (index % 5) + 1,
    colour: "white",
    opponent: { userId: BO, displayName: "Bo Lind" },
    result: "1-0",
    kind: "regular",
    rating: { before: 1100, after: 1114 },
    opponentRating: 1180,
    nightResult: { place: 2, points: 3.5 },
    ...part,
  };
}
const pageFrom = (offset: number, total = 120): CardGamesPage => ({
  games: Array.from({ length: Math.min(CARD_PAGE_SIZE, total - offset) }, (_, index) => game(offset + index)),
  total,
});

function show(
  {
    found = card,
    roles = ["player"] as Role[],
    viewer = ME,
    games = (_: string, offset: number) => Promise.resolve(pageFrom(offset)),
  }: {
    found?: PlayerCard | null | Promise<PlayerCard | null>;
    roles?: Role[];
    viewer?: string;
    games?: NonNullable<ProfileStore["loadCardGames"]>;
  } = {},
  id = ED,
) {
  const store = {
    load: vi.fn(),
    save: vi.fn(),
    agree: vi.fn(),
    loadRating: vi.fn(),
    loadHistory: vi.fn(),
    loadCard: vi.fn<NonNullable<ProfileStore["loadCard"]>>(() => Promise.resolve(found)),
    loadCardGames: vi.fn<NonNullable<ProfileStore["loadCardGames"]>>(games),
  };
  const auth: AuthValue = { state: { status: "signed-in", session: sessionOf(roles, viewer) }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() };
  const view = render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[`/players/${id}`]}>
        <Routes>
          <Route path="/players/:id" element={<PlayerCardRoute profiles={store as unknown as ProfileStore} now={() => NOW} />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
  return { store, view };
}

const settle = () => act(() => Promise.resolve());
const region = (name: string) => within(screen.getByRole("region", { name }));
const open = async () => {
  const fold = screen.getByText(/^All games · /).closest("details")!;
  fold.open = true;
  fireEvent(fold, new Event("toggle"));
  await settle();
  return fold;
};

describe("a player card", () => {
  it("reads the player in the address, and heads the card with their name", async () => {
    const { store } = show();
    expect(await screen.findByRole("heading", { level: 1, name: "Eli Ruiz" })).toBeInTheDocument();
    expect(store.loadCard).toHaveBeenCalledExactlyOnceWith(ED);
  });

  it("leads with the club rating, provisional while it is, and how many rated games it rests on", async () => {
    show();
    await screen.findByRole("heading", { level: 1 });
    const rating = region("Club rating");
    expect(rating.getByText("1146", { selector: ".rating-number" })).toBeInTheDocument();
    expect(rating.getByText("Provisional")).toBeInTheDocument();
    expect(rating.getByText("Still settling, from 6 rated games.")).toBeInTheDocument();
  });

  it("draws the rating with one point per night, with words for a screen reader", async () => {
    show();
    await screen.findByRole("heading", { level: 1 });
    const line = region("Club rating").getByRole("img", { name: "Eli Ruiz's rating over their last 3 meetups, from 1110 to 1146." });
    expect(line.querySelectorAll("line")).toHaveLength(3);
    expect(line.querySelector("polyline")!.getAttribute("points")!.split(" ")).toHaveLength(3);
  });

  it("has the record as a real table: games, W, D, L and the rating change, in total and by colour in full", async () => {
    show();
    await screen.findByRole("heading", { level: 1 });
    const table = region("Record").getByRole("table");
    expect(within(table).getAllByRole("columnheader").map((header) => header.textContent)).toEqual(["Total", "White", "Black"]);
    const row = (name: RegExp) => within(table).getByRole("row", { name });
    expect(within(row(/^Games/)).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["4", "2", "2"]);
    expect(within(row(/^Won/)).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["2" + "50%", "2" + "100%", "0"]);
    expect(within(row(/^Drew/)).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["1" + "25%", "0", "1" + "50%"]);
    expect(within(row(/^Lost/)).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["1" + "25%", "0", "1" + "50%"]);
    expect(within(row(/^Rating change/)).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["+14", "+26", "−12"]);
    // W, D and L are shown; a screen reader hears the word.
    expect(within(row(/^Won/)).getByText("W")).toHaveAttribute("aria-hidden", "true");
    // Byes and forfeits are not games: they are counted underneath.
    expect(region("Record").getByText("Byes 1 · Opponent didn't come 0 · Not there 0")).toBeInTheDocument();
  });

  it("lists the seasons, the latest first, each a link to its table with the player's row marked", async () => {
    show();
    await screen.findByRole("heading", { level: 1 });
    expect(region("Seasons").getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Autumn season 3rd · 86 pts · 6 meetups", `/season/s2?player=${ED}`],
      ["Warm-up season 11th · 20 pts · 2 meetups", `/season/s1?player=${ED}`],
    ]);
  });

  it("never shows an email, the viewer's or anyone's", async () => {
    show();
    await screen.findByRole("heading", { level: 1 });
    await open();
    expect(document.body.textContent).not.toMatch(/@|example\.com/);
  });

  it("goes wide on a laptop, with every game a pane of its own", async () => {
    show();
    const page = (await screen.findByRole("heading", { level: 1 })).parentElement!;
    expect(page).toHaveClass("panel", "profile", "wide");
    expect(screen.getByText(/^All games · /).closest("section")!.parentElement).toBe(page);
  });
});

describe("every game on the card", () => {
  it("is folded, closed, behind a native fold that says how many, and read only once it is opened", async () => {
    const { store } = show();
    await screen.findByRole("heading", { level: 1 });
    const fold = screen.getByText("All games · 120").closest("details")!;
    expect(fold).not.toHaveAttribute("open");
    expect(store.loadCardGames).not.toHaveBeenCalled();
    await open();
    expect(store.loadCardGames).toHaveBeenCalledExactlyOnceWith(ED, 0);
  });

  it("shows the first fifty, newest first and grouped by night, then fifty more on Show more", async () => {
    const { store } = show();
    await screen.findByRole("heading", { level: 1 });
    const fold = within(await open());
    expect(fold.getByRole("status")).toHaveTextContent("50 of 120 games.");
    fireEvent.click(fold.getByRole("button", { name: "Show more" }));
    await settle();
    expect(store.loadCardGames).toHaveBeenLastCalledWith(ED, 50);
    expect(fold.getByRole("status")).toHaveTextContent("100 of 120 games.");
    fireEvent.click(fold.getByRole("button", { name: "Show more" }));
    await settle();
    expect(store.loadCardGames).toHaveBeenLastCalledWith(ED, 100);
    expect(fold.getByRole("status")).toHaveTextContent("All 120 games.");
    expect(fold.queryByRole("button", { name: "Show more" })).toBeNull();
    // Each night once in the list: 120 games in 24 nights of five.
    expect(document.querySelectorAll(".card-game-list .history-night")).toHaveLength(24);
  });

  it("reads each game as the round, the colour in full, W, D or L with its word, the change and the opponent with their rating then", async () => {
    show({ games: () => Promise.resolve({ games: [game(0, { round: 2 })], total: 1 }) });
    await screen.findByRole("heading", { level: 1 });
    const fold = within(await open());
    const [row] = fold.getAllByRole("listitem");
    expect(row).toHaveTextContent("Round 2 White Wwon +14 Bo Lind (1180)");
    expect(within(row!).getByText("W")).toHaveAttribute("aria-hidden", "true");
    expect(within(row!).getByText("won")).toHaveClass("visually-hidden");
    // The opponent's name opens the opponent's card.
    expect(within(row!).getByRole("link", { name: "Bo Lind" })).toHaveAttribute("href", `/players/${BO}`);
  });

  it("heads each night with its name, a link to its table, its day, and the player's place and points", async () => {
    show({ games: () => Promise.resolve({ games: [game(0)], total: 1 }) });
    await screen.findByRole("heading", { level: 1 });
    const fold = within(await open());
    const heading = fold.getAllByRole("heading", { level: 3 })[0]!;
    expect(heading).toHaveTextContent("Swiss night 1 Thursday, November 12 · 2nd · 3½ pts");
    expect(within(heading).getByRole("link", { name: "Swiss night 1" })).toHaveAttribute("href", "/nights/1");
  });

  it("names the section on a night in sections, where the place is", async () => {
    show({ games: () => Promise.resolve({ games: [game(0, { section: "Open" }), game(5, { section: "Under 1000", nightResult: null })], total: 2 }) });
    await screen.findByRole("heading", { level: 1 });
    const [first, second] = within(await open()).getAllByRole("heading", { level: 3 });
    expect(first).toHaveTextContent("Swiss night 1 Thursday, November 12 · 2nd in Open · 3½ pts");
    expect(second).toHaveTextContent("Swiss night 2 Thursday, November 12 · Under 1000");
  });

  it("lists byes and forfeits too, with no rating change", async () => {
    const games = [
      game(0, { opponent: null, result: "+/-", rating: null, opponentRating: null }),
      game(1, { result: "-/+", rating: null }),
    ];
    show({ games: () => Promise.resolve({ games, total: 2 }) });
    await screen.findByRole("heading", { level: 1 });
    const fold = within(await open());
    expect(fold.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Round 1 Bye", "Round 2 White Not there  Bo Lind (1180)"]);
    expect(fold.getByText("Byes, forfeits and unrated games don't move a rating.")).toBeInTheDocument();
  });

  it("says when the games could not be fetched, and lets the player try again", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    let fail = true;
    show({ games: (_, offset) => (fail ? Promise.reject(new Error("offline")) : Promise.resolve(pageFrom(offset))) });
    await screen.findByRole("heading", { level: 1 });
    const fold = within(await open());
    expect(fold.getByRole("alert")).toHaveTextContent("We couldn't fetch the games.");
    fail = false;
    fireEvent.click(fold.getByRole("button", { name: "Show more" }));
    await settle();
    expect(fold.getByRole("status")).toHaveTextContent("50 of 120 games.");
    error.mockRestore();
  });

  it("says so when there are none", async () => {
    show({ found: { ...card, gameCount: 0 }, games: () => Promise.resolve({ games: [], total: 0 }) });
    await screen.findByRole("heading", { level: 1 });
    const fold = within(await open());
    expect(fold.getByText("No games yet. Each one shows up here once its result is final.")).toBeInTheDocument();
  });
});

describe("a hidden rating on a card", () => {
  const hidden: PlayerCard = { ...card, ratingHidden: true };

  it("says Rating hidden to another member, for the number, the line and the rating changes", async () => {
    show({ found: hidden });
    await screen.findByRole("heading", { level: 1 });
    expect(region("Club rating").getByText("Rating hidden")).toBeInTheDocument();
    expect(region("Club rating").queryByText("1146")).toBeNull();
    expect(region("Club rating").queryByRole("img")).toBeNull();
    const change = region("Record").getByRole("row", { name: /^Rating change/ });
    expect(within(change).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["Rating hidden"]);
    // The games and their results stay: only the rating is the player's to hide.
    expect(region("Record").getByRole("row", { name: /^Games/ })).toHaveTextContent("422");
    const fold = within(await open());
    expect(fold.getByText("Rating hidden: no rating changes.")).toBeInTheDocument();
    expect(fold.getAllByRole("listitem")[0]).not.toHaveTextContent("+14");
  });

  it("shows it to the player themselves, and to staff, as everywhere else", async () => {
    show({ found: hidden, viewer: ED });
    expect(await screen.findByRole("heading", { level: 1, name: "Eli Ruiz (you)" })).toBeInTheDocument();
    expect(region("Club rating").getByText("1146", { selector: ".rating-number" })).toBeInTheDocument();
    expect(region("Club rating").getByRole("link", { name: "Your profile" })).toHaveAttribute("href", "/me");
    cleanup();

    show({ found: hidden, roles: ["organizer"] });
    await screen.findByRole("heading", { level: 1, name: "Eli Ruiz" });
    expect(region("Club rating").getByText("1146", { selector: ".rating-number" })).toBeInTheDocument();
    expect(screen.queryByText("Rating hidden")).toBeNull();
  });
});

describe("a card with nobody to show", () => {
  it("says there is no such player", async () => {
    show({ found: null });
    expect(await screen.findByRole("heading", { level: 1, name: "No such player" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "The season" })).toHaveAttribute("href", "/season");
  });

  it("shows a removed player as their placeholder and nothing more", async () => {
    show({ found: { ...card, player: { userId: ED, displayName: "Former player 3", removed: true } } });
    expect(await screen.findByRole("heading", { level: 1, name: "Former player 3" })).toBeInTheDocument();
    expect(screen.queryByRole("region")).toBeNull();
    expect(screen.queryByText("1146")).toBeNull();
  });

  it("says when the card could not be fetched", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    show({ found: Promise.reject(new Error("offline")) });
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't fetch this player's card.");
    error.mockRestore();
  });

  it("renders nothing in a build with no backend", () => {
    const auth: AuthValue = { state: { status: "signed-in", session: sessionOf() }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() };
    const { container } = render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={[`/players/${ED}`]}>
          <Routes>
            <Route path="/players/:id" element={<PlayerCardRoute profiles={null} />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
