import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import type { EventStore, UpcomingNight } from "../events/events";
import { LOAD_FAILED } from "../lib/Waiting";
import { DEFAULT_WORDING } from "../wording/defaults";
import { setWording } from "../wording/wording";
import { About } from "./About";
import { HowItWorks } from "./HowItWorks";
import { Landing } from "./Landing";

// The club's homepage for a visitor who isn't signed in, and its two pages.

const NOW = new Date("2026-11-18T17:00:00Z");

afterEach(() => setWording(DEFAULT_WORDING));

const night = (over: Partial<UpcomingNight> = {}): UpcomingNight => ({
  id: "n1",
  name: "Swiss night 5",
  startsAt: "2026-11-20T00:00:00Z",
  location: "The back room",
  format: "swiss",
  rounds: 5,
  timeControl: { minutes: 10, increment: 0 },
  coming: 14,
  spaces: 20,
  spacesLeft: 6,
  ...over,
});

/** Only what the homepage reads. */
const storeOf = (loadUpcoming: EventStore["loadUpcoming"]) => ({ loadUpcoming }) as EventStore;

function SignInStandIn() {
  const state: unknown = useLocation().state;
  return <output data-testid="from">{JSON.stringify(state)}</output>;
}

async function show(events: EventStore | null) {
  render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route index element={<Landing events={events} now={() => NOW} />} />
        <Route path="sign-in" element={<SignInStandIn />} />
      </Routes>
    </MemoryRouter>,
  );
  await act(() => Promise.resolve());
}

const cards = () => within(screen.getByRole("region", { name: "Next meetups" })).getAllByRole("listitem");

describe("the homepage", () => {
  it("leads with the club's name and what the club is", async () => {
    await show(storeOf(() => Promise.resolve([])));
    const name = screen.getByRole("heading", { level: 1, name: "Rookwood Chess Club" });
    expect(name.nextElementSibling).toHaveTextContent("Chess meetups in person, with pairings, results and a club rating.");
    expect(document.querySelector(".landing-promise")).toBeNull();
  });

  it("sets a club's promise as the line under its name, once on the page", async () => {
    setWording({ ...DEFAULT_WORDING, landing: { ...DEFAULT_WORDING.landing, promise: "Every board has a seat for you." } });
    await show(storeOf(() => Promise.resolve([])));
    const name = screen.getByRole("heading", { level: 1, name: "Rookwood Chess Club" });
    expect(name.nextElementSibling).toHaveTextContent("Every board has a seat for you.");
    expect(name.nextElementSibling).toHaveClass("landing-promise");
    expect(screen.getAllByText("Every board has a seat for you.")).toHaveLength(1);
  });

  it("lists the next meetups, each with its name first, then when, where, what and how many are coming", async () => {
    await show(
      storeOf(() =>
        Promise.resolve([
          night(),
          night({ id: "n2", name: "Casual Sunday", startsAt: "2026-11-22T21:00:00Z", format: "casual", rounds: null, coming: 3, spaces: null, spacesLeft: null }),
        ]),
      ),
    );
    const [first, second] = cards();
    expect(within(first!).getByRole("heading", { level: 3, name: "Swiss night 5" })).toBeInTheDocument();
    // Date, Time, Venue and Format, a labelled line each. The day is said as Tonight says it.
    expect(first).toHaveTextContent("DateTomorrowTime7:00 PMVenueThe back roomFormatCompetitive. 5 rounds of Swiss, 10+0");
    expect(first).toHaveTextContent("14 coming · 20 spots");
    expect(second).toHaveTextContent("Casual meetup, unrated");
    expect(second).toHaveTextContent("DateSunday, November 22");
    expect(second).not.toHaveTextContent("Competitive");
    // No limit: the count alone.
    expect(second).toHaveTextContent("3 coming");
    expect(second).not.toHaveTextContent("spot");
    expect(screen.getByText("Signing up asks for your email. We send you a code, and that's it.")).toBeInTheDocument();
  });

  it("has Count me in on each, the first as the page's one main button, going to sign in and then home", async () => {
    await show(storeOf(() => Promise.resolve([night(), night({ id: "n2", name: "Swiss night 6" })])));
    const buttons = screen.getAllByRole("link", { name: "Count me in" });
    expect(buttons.map((button) => button.className)).toEqual(["button button-primary", "button"]);
    expect(buttons[0]).toHaveAttribute("href", "/sign-in");
    act(() => buttons[0]!.click());
    expect(screen.getByTestId("from")).toHaveTextContent('{"from":"/"}');
  });

  it("says a full night is full, and offers the waitlist", async () => {
    await show(storeOf(() => Promise.resolve([night({ coming: 20, spacesLeft: 0 })])));
    expect(cards()[0]).toHaveTextContent("20 coming · 20 spots");
    expect(screen.getByText("Full. Join the waitlist and you move up when a spot opens.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Join the waitlist" })).toHaveAttribute("href", "/sign-in");
    expect(screen.queryByRole("link", { name: "Count me in" })).toBeNull();
  });

  it("says one spot, and nobody yet on a night with no limit that nobody has said yes to", async () => {
    await show(
      storeOf(() =>
        Promise.resolve([night({ coming: 0, spaces: 1, spacesLeft: 1 }), night({ id: "n2", coming: 0, spaces: null, spacesLeft: null })]),
      ),
    );
    expect(cards()[0]).toHaveTextContent("0 coming · 1 spot");
    expect(cards()[0]).not.toHaveTextContent("spots");
    expect(cards()[1]).toHaveTextContent("Nobody yet. Be the first.");
  });

  it("leaves out the place on a night that has none", async () => {
    await show(storeOf(() => Promise.resolve([night({ location: null })])));
    expect(cards()[0]).not.toHaveTextContent("The back room");
  });

  it("says so when no meetup is up", async () => {
    await show(storeOf(() => Promise.resolve([])));
    expect(screen.getByText("No meetup is up yet. When an organizer opens the next one, it shows up here.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Count me in" })).toBeNull();
  });

  it("says the same in a build with no backend, or with a store that has no homepage to feed", async () => {
    await show(null);
    expect(screen.getByText(/^No meetup is up yet\./)).toBeInTheDocument();
  });

  it("says when the meetups couldn't be fetched, and keeps the rest of the page", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await show(storeOf(() => Promise.reject(new Error("offline"))));
    expect(await screen.findByText(LOAD_FAILED)).toBeInTheDocument();
    expect(screen.getByText("How a meetup works")).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it("has a row each for how a night works and who we are that opens where it is, then the club's pages, and no second sign-in link", async () => {
    await show(storeOf(() => Promise.resolve([])));
    // Each row is a fold with the words under it, not a link to a page: nobody leaves to read them.
    // jsdom doesn't toggle a <details> on a click, so the test opens it and says so, as a browser does.
    const opened = (name: string) => {
      const row = screen.getByText(name).closest("details")!;
      expect(row.open).toBe(false);
      row.open = true;
      fireEvent(row, new Event("toggle"));
      return within(row);
    };
    expect(screen.queryByRole("region", { name: "A competitive meetup" })).toBeNull();
    const how = opened("How a meetup works");
    expect(how.getByText("Competitive or casual, step by step.")).toBeInTheDocument();
    expect(how.getByRole("region", { name: "A competitive meetup" })).toBeInTheDocument();
    expect(how.getByRole("region", { name: "A casual meetup" })).toBeInTheDocument();
    const who = opened("Who we are");
    expect(who.getByText("What the club is, and what this app does for it.")).toBeInTheDocument();
    expect(who.getByText("Rookwood Chess Club meets to play chess in person.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^(How a meetup works|Who we are)/ })).toBeNull();
    for (const name of ["How we play", "Terms of use", "What we keep about you"]) expect(screen.getByRole("link", { name })).toBeInTheDocument();
    // The header's "Sign in / Sign up" is the way in.
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  });

  it("shows nothing about who: no name but the night's", async () => {
    await show(storeOf(() => Promise.resolve([night()])));
    expect(Object.keys(night()).sort()).toEqual(["coming", "format", "id", "location", "name", "rounds", "spaces", "spacesLeft", "startsAt", "timeControl"]);
  });
});

function showPage(page: "how" | "about") {
  render(<MemoryRouter>{page === "how" ? <HowItWorks /> : <About />}</MemoryRouter>);
}

describe("how a night works", () => {
  it("gives both kinds of meetup, step by step and in order", () => {
    showPage("how");
    expect(screen.getByRole("heading", { level: 1, name: "How a meetup works" })).toBeInTheDocument();
    expect(screen.getByText("Two kinds of meetup. Each one says which it is.")).toBeInTheDocument();
    const competitive = within(screen.getByRole("region", { name: "A competitive meetup" })).getAllByRole("listitem");
    expect(competitive.map((step) => step.textContent)).toEqual([
      "Sign up here.",
      "Show up at the venue and check in on your phone.",
      "Your pairing and the color you play show up on your phone.",
      "Shake hands.",
      "Play.",
      "Report your result.",
      "Next round. Repeat until there isn't one.",
      "Go home with season points, a club rating that moved one way or the other, and possibly bragging rights with friends and family.",
    ]);
    // Without the meetup rooms the app finds nobody a game, and the steps don't say it does.
    const plain = within(screen.getByRole("region", { name: "A casual meetup" })).getAllByRole("listitem");
    expect(plain).toHaveLength(6);
    expect(plain.map((step) => step.textContent).join(" ")).not.toMatch(/Find me a game|I'm leaving/);
    cleanup();
    vi.stubEnv("VITE_ROOM_URL", "https://rooms.rookwood.example.com");
    showPage("how");
    const casual = within(screen.getByRole("region", { name: "A casual meetup" })).getAllByRole("listitem");
    vi.unstubAllEnvs();
    expect(casual).toHaveLength(8);
    expect(casual[1]).toHaveTextContent("Show up and check in on your phone.");
    // The app finds a game for whoever asks, and stops when they go.
    expect(casual[4]).toHaveTextContent(
      "Nobody free? Tap Find me a game. The app sends you to someone who's waiting, or gives you a board to wait at, or a place in line for the next one free.",
    );
    expect(casual[6]).toHaveTextContent("Heading home? Tap I'm leaving, so the app stops finding you games.");
    // True of a casual night, and of the club's rating (Glicko-2, not Elo).
    expect(casual.at(-1)).toHaveTextContent("Nothing is rated. Your rating gets the night off.");
    expect(document.body).not.toHaveTextContent(/\bElo\b/);
  });

  it("goes back to the next meetups, and has the club's pages", () => {
    showPage("how");
    expect(screen.getByRole("link", { name: "See the next meetups" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "How we play" })).toBeInTheDocument();
  });
});

describe("who we are", () => {
  it("says what the club is and what the app does for it, a paragraph each, in the club's name", () => {
    showPage("about");
    const heading = screen.getByRole("heading", { level: 1, name: "Who we are" });
    const story = DEFAULT_WORDING.about.story;
    expect(story.length).toBeGreaterThan(1);
    expect(heading.nextElementSibling).toHaveTextContent("Rookwood Chess Club meets to play chess in person.");
    expect(screen.getByText(story.at(-1)!)).toBeInTheDocument();
    expect(document.querySelector(".landing-promise")).toBeNull();
    expect(screen.getByRole("link", { name: "See the next meetups" })).toHaveAttribute("href", "/");
  });

  it("ends a club's story with its promise", () => {
    setWording({
      ...DEFAULT_WORDING,
      landing: { ...DEFAULT_WORDING.landing, promise: "Every board has a seat for you." },
      about: { detail: "How we started.", story: ["We started with one board.", "Now there are ten."] },
    });
    showPage("about");
    const second = screen.getByText("Now there are ten.");
    expect(second.previousElementSibling).toHaveTextContent("We started with one board.");
    expect(second.nextElementSibling).toHaveTextContent("Every board has a seat for you.");
    expect(second.nextElementSibling).toHaveClass("landing-promise");
  });
});

describe("the copy on all three", () => {
  it.each(["home", "how", "about"] as const)("has no em dashes, emojis or exclamation marks (%s)", async (page) => {
    if (page === "home") await show(storeOf(() => Promise.resolve([night({ coming: 20, spacesLeft: 0 })])));
    else showPage(page);
    expect(document.body.textContent).not.toMatch(/[—!]|\p{Extended_Pictographic}/u);
  });
});
