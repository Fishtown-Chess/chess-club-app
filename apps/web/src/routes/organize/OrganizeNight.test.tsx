import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { AuthContext, type AuthValue, type Session } from "../../auth/auth";
import { CheckInKeptError, type Attendee, type Board, type BoardPlayer, type EventStore, type Round, type Tonight } from "../../events/events";
import { FunctionError, type ClubFunctions, type NightStatus, type RoundRobinStatus } from "../../functions/functions";
import { PairedOnError, StaleError, type Member, type OrganizerNight, type OrganizerStore, type OrganizerTap } from "../../organize/organize";
import type { Settled } from "../../organize/settled";
import type { LeagueStore } from "../../leagues/leagues";
import { OrganizeNightRoute } from "./OrganizeNight";

const session: Session = {
  user: { id: "u-olu", email: "olu.adeyemi@example.com" },
  profile: { displayName: "Olu Adeyemi", confirmed: true },
  roles: ["organizer"],
};
const auth: AuthValue = {
  state: { status: "signed-in", session },
  refresh: () => Promise.resolve(),
  signOut: () => Promise.resolve(),
};
// Friday 20 November 2026, half past seven in the evening in Rookwood.
const NOW = new Date("2026-11-21T00:30:00Z");
/** The clock the screen reads, which a test may move on. */
let clock = NOW;
const readClock = () => clock;
beforeEach(() => {
  clock = NOW;
});

const night = (status: OrganizerNight["status"], id = "e2"): OrganizerNight => ({
  id,
  name: "Swiss night 2",
  status,
  format: "swiss",
  startsAt: "2026-11-21T00:00:00Z",
  checkinOpensAt: "2026-11-20T23:00:00Z",
  checkinClosesAt: "2026-11-21T00:00:00Z",
  location: "The back room",
  rounds: 5,
  timeControl: { minutes: 10, increment: 0 },
  seasonId: "winter",
});

const player = (userId: string, displayName: string, rating: number | null = 1000): BoardPlayer => ({ userId, displayName, rating });
const ellie = player("u-ellie", "Ellie Park", 1180);
const priya = player("u-priya", "Priya Raman", 812);
const marcus = player("u-marcus", "Marcus Bell", 1810);
const dee = player("u-dee", "Dee Okafor", 1200);
const wes = player("u-wes", "Walk-in Wes", null);
const ana = player("u-ana", "Ana Silva", 1100);
const sam = player("u-sam", "Sam Lee", 950);
const kim = player("u-kim", "Kim Ito", 990);
const lee = player("u-lee", "Lee Chen", 700);

const attendee = (who: BoardPlayer, checkedIn: boolean, signedUp = true): Attendee => ({ ...who, signedUp, checkedIn });
const board = (n: number, white: BoardPlayer, black: BoardPlayer | null, more: Partial<Board> = {}): Board => ({
  board: n,
  gameId: `g${n}`,
  white,
  black,
  result: null,
  status: "pending",
  reportedBy: null,
  noShowClaim: null,
  disputedAs: null,
  ratingChange: null,
  ...more,
});

const beforeRound1: Tonight = {
  night: night("open"),
  attendees: [attendee(ellie, true), attendee(priya, true), attendee(marcus, false)],
  rounds: [],
  final: null,
};

/** Round 1 with one of everything an organizer may have to settle. */
const busyRound: Round = {
  number: 1,
  boards: [
    board(1, ellie, priya, { result: "1-0", status: "flagged", reportedBy: "u-ellie", disputedAs: "It was a draw (1/2-1/2)." }),
    board(2, marcus, dee, { noShowClaim: { id: "c1", claimedBy: "u-marcus", absentUserId: "u-dee" } }),
    board(3, wes, ana),
    board(4, sam, kim, { result: "0-1", status: "final" }),
    board(5, lee, null, { result: "+/-", status: "final" }),
  ],
};
/** Round 1 with every game settled: nothing holds up the next pairing, or closing. */
const settledRound: Round = {
  number: 1,
  boards: busyRound.boards.map((b) => ({ ...b, status: "final" as const, result: b.result ?? "1-0", noShowClaim: null, disputedAs: null })),
};
const duringRound1: Tonight = {
  ...beforeRound1,
  attendees: [ellie, priya, marcus, dee, wes, ana, sam, kim, lee].map((who) => attendee(who, true)),
  rounds: [busyRound],
};

const status = (more: Partial<NightStatus> = {}): NightStatus => ({
  eventId: "e2",
  name: "Swiss night 2",
  status: "open",
  format: "swiss",
  rounds: 5,
  roundsPaired: 0,
  nextRound: 1,
  checkedIn: 2,
  canPair: true,
  blockers: [],
  nextBye: null,
  ...more,
});

function fakes({
  nights = [night("open")],
  details = beforeRound1,
  nightStatus = status(),
  members = [],
}: { nights?: OrganizerNight[]; details?: Tonight | null; nightStatus?: NightStatus; members?: Member[] } = {}) {
  const organize = {
    loadNights: vi.fn(() => Promise.resolve(nights)),
    loadNight: vi.fn((id: string) => Promise.resolve(nights.find((candidate) => candidate.id === id) ?? null)),
    createNight: vi.fn(() => Promise.resolve("e9")),
    updateNight: vi.fn(() => Promise.resolve()),
    setNightStatus: vi.fn(() => Promise.resolve()),
    createSeason: vi.fn(() => Promise.resolve("s9")),
    updateSeason: vi.fn(() => Promise.resolve()),
    findMembers: vi.fn(() => Promise.resolve(members)),
    setResult: vi.fn(() => Promise.resolve()),
    reopenGame: vi.fn(() => Promise.resolve()),
    restoreReport: vi.fn(() => Promise.resolve()),
    settleClaim: vi.fn(() => Promise.resolve()),
    settleDispute: vi.fn(() => Promise.resolve()),
    deleteDraft: vi.fn(() => Promise.resolve()),
    loadSettled: vi.fn(() => Promise.resolve(new Map<string, Settled>())),
  } satisfies OrganizerStore;
  const nothing = vi.fn(() => Promise.resolve());
  const events = {
    loadTonight: vi.fn(() => Promise.resolve(null)),
    loadPastNights: vi.fn(() => Promise.resolve([])),
    loadNight: vi.fn(() => Promise.resolve(details)),
    loadSeasons: vi.fn(() => Promise.resolve([])),
    loadSeason: vi.fn(() => Promise.resolve(null)),
    signUp: nothing,
    withdraw: nothing,
    checkIn: vi.fn(() => Promise.resolve()),
    undoCheckIn: vi.fn(() => Promise.resolve()),
    reportResult: nothing,
    disputeResult: nothing,
    claimNoShow: nothing,
  } satisfies EventStore;
  const functions = {
    nightStatus: vi.fn(() => Promise.resolve(nightStatus)),
    pairRound: vi.fn(() => Promise.resolve({ eventId: "e2", created: true, round: { id: "r1", number: 1, boards: [] } })),
    unpairRound: vi.fn(() => Promise.resolve({ eventId: "e2", round: 1, deleted: true })),
    closeNight: vi.fn(() => Promise.resolve({ eventId: "e2", closed: true, rounds: 1, results: [] })),
    recomputeStandings: vi.fn(() => Promise.resolve({ eventId: "e2", changed: false, rounds: 1, results: [] })),
  } satisfies ClubFunctions;
  return { organize, events, functions };
}

async function show(made = fakes(), id = "e2") {
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[`/organize/nights/${id}`]}>
        <Routes>
          <Route
            path="/organize/nights/:id"
            element={<OrganizeNightRoute organize={made.organize} events={made.events} functions={made.functions} now={readClock} />}
          />
          <Route path="/organize" element={<h1>All the meetups</h1>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
  await screen.findByRole("heading", { level: 1 });
  return made;
}

const click = (name: string | RegExp, within_: HTMLElement = document.body) =>
  fireEvent.click(within(within_).getByRole("button", { name }));
/** Opens the row at the foot that holds what this phase of the night doesn't lead with. */
const openMore = () => fireEvent.click(screen.getByText("More for today", { selector: "summary" }));
/** The results board's row for one board. */
const row = (n: number) =>
  within(screen.getByRole("region", { name: /^Results, round/ }))
    .getAllByRole("listitem")
    .find((item) => item.textContent?.startsWith(`Board ${n} `))!;

describe("a draft night", () => {
  it("says players can't see it, and opens it", async () => {
    const made = await show(fakes({ nights: [night("draft")] }));
    expect(screen.getByRole("heading", { name: "Swiss night 2" })).toBeInTheDocument();
    expect(screen.getByText("A draft. Players can't see it until you open it.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Change it" })).toHaveAttribute("href", "/organize/nights/e2/edit");
    expect(screen.queryByRole("region", { name: "Rounds" })).toBeNull();
    expect(made.events.loadNight).not.toHaveBeenCalled();
    expect(made.functions.nightStatus).not.toHaveBeenCalled();
    click("Open it");
    await waitFor(() => expect(made.organize.setNightStatus).toHaveBeenCalledWith("e2", "open"));
    await waitFor(() => expect(made.organize.loadNight).toHaveBeenCalledTimes(2));
  });
});

describe("deleting a draft", () => {
  it("asks first, deletes it, and goes back to the list", async () => {
    const made = await show(fakes({ nights: [night("draft")] }));
    click("Delete this draft");
    expect(screen.getByText("Delete Swiss night 2? It was never opened, so nobody has seen it. This can't be undone.")).toBeInTheDocument();
    click("Go back");
    expect(made.organize.deleteDraft).not.toHaveBeenCalled();
    click("Delete this draft");
    click("Yes, delete it");
    await waitFor(() => expect(made.organize.deleteDraft).toHaveBeenCalledWith("e2"));
    expect(await screen.findByRole("heading", { name: "All the meetups" })).toBeInTheDocument();
  });

  it("is offered for a draft only", async () => {
    await show();
    expect(screen.queryByRole("button", { name: "Delete this draft" })).toBeNull();
  });

  it("says so when the draft was opened on another phone first", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = fakes({ nights: [night("draft")] });
    made.organize.deleteDraft.mockRejectedValue(new StaleError());
    await show(made);
    click("Delete this draft");
    click("Yes, delete it");
    expect(await screen.findByRole("alert")).toHaveTextContent("That changed on another phone before this got there");
  });
});

describe("an open night before round 1", () => {
  it("checks people in, and takes back a check-in for someone who left", async () => {
    const made = await show();
    const here = within(await screen.findByRole("region", { name: "Here · 2" }));
    expect(here.getByText("Ellie Park (1180)")).toBeInTheDocument();
    expect(here.getByText("Said they're coming · 1")).toBeInTheDocument();
    fireEvent.click(here.getAllByRole("button", { name: "Check in" })[0]!);
    await waitFor(() => expect(made.events.checkIn).toHaveBeenCalledWith("e2", "u-marcus"));
    await waitFor(() => expect(here.getByRole("button", { name: "Undo: Ellie Park's check-in" })).toBeEnabled());
    fireEvent.click(here.getByRole("button", { name: "Undo: Ellie Park's check-in" }));
    await waitFor(() => expect(made.events.undoCheckIn).toHaveBeenCalledWith("e2", "u-ellie"));
  });

  it("marks who is on their first night, in words, for whoever is greeting", async () => {
    const made = fakes();
    const firstNights = vi.fn(() => Promise.resolve(new Set(["u-ellie"])));
    Object.assign(made.organize, { firstNights });
    await show(made);
    const here = within(await screen.findByRole("region", { name: "Here · 2" }));
    expect(await here.findByText("1 person here is on their first meetup. Say hello.")).toBeInTheDocument();
    expect(here.getByText("Ellie Park (1180)").closest("li")).toHaveTextContent("Ellie Park (1180) · first meetup");
    expect(here.getByText("Priya Raman (812)").closest("li")).not.toHaveTextContent("first meetup");
    // Somebody who said they're coming has not come yet: no night is theirs so far.
    expect(here.getByText("Marcus Bell (1810)").closest("li")).not.toHaveTextContent("first meetup");
    expect(firstNights).toHaveBeenCalledWith({ id: "e2", startsAt: night("open").startsAt });
  });

  it("marks nobody when it cannot tell, and the list works as before", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = fakes();
    Object.assign(made.organize, { firstNights: vi.fn(() => Promise.reject(new Error("offline"))) });
    await show(made);
    const here = within(await screen.findByRole("region", { name: "Here · 2" }));
    await waitFor(() => expect(console.error).toHaveBeenCalledWith("Could not find who is on their first meetup", expect.any(Error)));
    expect(here.queryByText(/first meetup/)).toBeNull();
    expect(here.getAllByRole("button", { name: /^Undo: .+'s check-in$/ })).toHaveLength(2);
  });

  it("marks who gave no rating of their own, and says to ask before round 1", async () => {
    const unrated: Tonight = {
      ...beforeRound1,
      attendees: [
        { ...attendee(ellie, true), ratingGiven: true },
        { ...attendee(wes, true), ratingGiven: false },
        { ...attendee(marcus, false), ratingGiven: false },
      ],
    };
    await show(fakes({ details: unrated }));
    const here = within(await screen.findByRole("region", { name: "Here · 2" }));
    expect(here.getByText("1 player here gave no rating of their own, so starts at 400.", { exact: false })).toBeInTheDocument();
    expect(here.getByText("Walk-in Wes").closest("li")).toHaveTextContent("Walk-in Wes · no rating given");
    expect(here.getByText("Ellie Park (1180)").closest("li")).not.toHaveTextContent("no rating given");
    expect(here.getByText("Marcus Bell (1810)").closest("li")).toHaveTextContent("no rating given");
  });

  it("shows an organizer a rating its player hid, marked, on the check-in list and nowhere else", async () => {
    // As the store hands it over: nothing beside the name, the number for this list alone.
    const ellieHidden = { ...ellie, rating: null };
    const hidden: Tonight = {
      ...duringRound1,
      attendees: duringRound1.attendees.map((person) =>
        person.userId === "u-ellie" ? { ...person, rating: null, hiddenRating: 1180 } : person,
      ),
      rounds: [{ ...busyRound, boards: busyRound.boards.map((b) => (b.white.userId === "u-ellie" ? { ...b, white: ellieHidden } : b)) }],
    };
    await show(fakes({ details: hidden, nightStatus: status({ canPair: false, roundsPaired: 1, nextRound: 2 }) }));
    const here = within(screen.getByRole("region", { name: /^Here · / }));
    expect(here.getByText("Ellie Park (1180)").closest("li")).toHaveTextContent("Ellie Park (1180) · hidden from players");
    expect(here.getByText("Priya Raman (812)").closest("li")).not.toHaveTextContent("hidden");
    // The boards and the table on the same page are the ones the room sees: the name alone.
    expect(screen.getAllByText(/Ellie Park \(1180\)/)).toHaveLength(1);
  });

  it("stops asking once round 1 is paired", async () => {
    const unrated: Tonight = {
      ...duringRound1,
      attendees: duringRound1.attendees.map((person) => ({ ...person, ratingGiven: person.userId !== "u-wes" })),
    };
    await show(fakes({ details: unrated, nightStatus: status({ canPair: false, roundsPaired: 1, nextRound: 2 }) }));
    expect(screen.queryByText(/gave no rating of their own/)).toBeNull();
    const here = within(screen.getByRole("region", { name: /^Here · / }));
    expect(here.getByText("Walk-in Wes").closest("li")).toHaveTextContent("no rating given");
  });

  it("marks someone as gone once the night is under way, and lists who left with a way back in", async () => {
    const withLeaver: Tonight = {
      ...duringRound1,
      attendees: duringRound1.attendees.map((person) =>
        person.userId === "u-lee" ? { ...person, checkedIn: false, leftAfterRound: 1 } : person,
      ),
    };
    const made = await show(fakes({ details: withLeaver, nightStatus: status({ canPair: false, roundsPaired: 1, nextRound: 2 }) }));
    const here = within(screen.getByRole("region", { name: /^Here · / }));
    expect(here.getByText("Left · 1")).toBeInTheDocument();
    expect(here.getByText("Lee Chen (700)").closest("li")).toHaveTextContent("left after round 1");
    fireEvent.click(here.getByRole("button", { name: "Back in: Lee Chen" }));
    await waitFor(() => expect(made.events.checkIn).toHaveBeenCalledWith("e2", "u-lee"));
    await waitFor(() => expect(here.getByRole("button", { name: "Mark as left: Ellie Park" })).toBeEnabled());
    fireEvent.click(here.getByRole("button", { name: "Mark as left: Ellie Park" }));
    await waitFor(() => expect(made.events.undoCheckIn).toHaveBeenCalledWith("e2", "u-ellie"));
  });

  it("marks a first-timer who has left too, so a greeter who missed them can still find them", async () => {
    const withLeaver: Tonight = {
      ...duringRound1,
      attendees: duringRound1.attendees.map((person) =>
        person.userId === "u-lee" ? { ...person, checkedIn: false, leftAfterRound: 1 } : person,
      ),
    };
    const made = fakes({ details: withLeaver, nightStatus: status({ canPair: false, roundsPaired: 1, nextRound: 2 }) });
    Object.assign(made.organize, { firstNights: vi.fn(() => Promise.resolve(new Set(["u-lee", "u-wes"]))) });
    await show(made);
    const here = within(screen.getByRole("region", { name: /^Here · / }));
    expect(await here.findByText("1 person here is on their first meetup. Say hello.")).toBeInTheDocument();
    expect(here.getByText("Lee Chen (700)").closest("li")).toHaveTextContent("Lee Chen (700) · first meetup · left after round 1");
    expect(here.getByText("Walk-in Wes").closest("li")).toHaveTextContent("first meetup");
  });

  it("finds a member who never said they were coming, and checks them in", async () => {
    const made = await show(
      fakes({
        members: [
          { userId: "u-wes", displayName: "Walk-in Wes", rating: null },
          { userId: "u-ellie", displayName: "Ellie Park", rating: 1180 },
        ],
      }),
    );
    fireEvent.change(screen.getByLabelText("Check in someone else"), { target: { value: "wes" } });
    click("Find");
    const found = within(await screen.findByRole("list", { name: "Members found" }));
    expect(made.organize.findMembers).toHaveBeenCalledWith("wes");
    expect(found.getAllByRole("listitem")[1]).toHaveTextContent("Here");
    fireEvent.click(found.getByRole("button", { name: "Check in" }));
    await waitFor(() => expect(made.events.checkIn).toHaveBeenCalledWith("e2", "u-wes"));
  });

  it("shows a hidden rating among the members found, marked", async () => {
    await show(fakes({ members: [{ userId: "u-dee", displayName: "Dee Okafor", rating: null, hiddenRating: 1200 }] }));
    fireEvent.change(screen.getByLabelText("Check in someone else"), { target: { value: "dee" } });
    click("Find");
    const found = within(await screen.findByRole("list", { name: "Members found" }));
    expect(found.getAllByRole("listitem")[0]).toHaveTextContent("Dee Okafor (1200) · hidden from players");
  });

  /** The line for a tap just made, and its "Undo" once that can be tapped. */
  async function undoOf(text: string) {
    const said = await screen.findByText(text);
    expect(said).toHaveAttribute("role", "status");
    clock = new Date(NOW.getTime() + 3_000);
    const undo = within(said.closest("li")!).getByRole("button", { name: "Undo" });
    await waitFor(() => expect(undo).toBeEnabled(), { timeout: 3_000 });
    return undo;
  }

  it("says a check-in where the tap was, with Undo, which takes it back", async () => {
    const made = fakes();
    made.events.checkIn.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue({ ...beforeRound1, attendees: [ellie, priya, marcus].map((who) => attendee(who, true)) });
      return Promise.resolve();
    });
    await show(made);
    click("Check in");
    const undo = await undoOf("Marcus Bell checked in.");
    // He is here now, and the line has his place in the list he was tapped in until it goes.
    const here = within(screen.getByRole("region", { name: "Here · 3" }));
    expect(here.getByText("Marcus Bell (1810)")).toBeInTheDocument();
    expect(here.getByText("Said they're coming · 0")).toBeInTheDocument();
    fireEvent.click(undo);
    await waitFor(() => expect(made.events.undoCheckIn).toHaveBeenCalledWith("e2", "u-marcus"));
    expect(screen.queryByText("Marcus Bell checked in.")).toBeNull();
  });

  it("says a check-in was taken back, with Undo, which checks them in again", async () => {
    const made = fakes();
    made.events.undoCheckIn.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue({ ...beforeRound1, attendees: [attendee(ellie, false), attendee(priya, true), attendee(marcus, false)] });
      return Promise.resolve();
    });
    await show(made);
    fireEvent.click(within(screen.getByRole("region", { name: "Here · 2" })).getByRole("button", { name: "Undo: Ellie Park's check-in" }));
    fireEvent.click(await undoOf("Ellie Park's check-in taken back."));
    await waitFor(() => expect(made.events.checkIn).toHaveBeenCalledWith("e2", "u-ellie"));
  });

  it("says who was marked as left, with Undo; if another phone has them back already, nothing is written", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const during = { ...duringRound1, attendees: duringRound1.attendees.map((person) => ({ ...person })) };
    const without = (userId: string): Tonight => ({
      ...during,
      attendees: during.attendees.map((person) => (person.userId === userId ? { ...person, checkedIn: false, leftAfterRound: 1 } : person)),
    });
    const made = fakes({ details: during, nightStatus: status({ canPair: false, roundsPaired: 1, nextRound: 2 }) });
    made.events.undoCheckIn.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue(without("u-ellie"));
      return Promise.resolve();
    });
    await show(made);
    click("Mark as left: Ellie Park");
    const undo = await undoOf("Ellie Park marked as left.");
    // Meanwhile another organizer has checked her back in, and this screen has looked again.
    made.events.loadNight.mockResolvedValue(during);
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Mark as left: Ellie Park" })).toBeInTheDocument());
    // The line is gone with her row back in its list, so there is nothing left to undo.
    expect(screen.queryByText("Ellie Park marked as left.")).toBeNull();
    expect(undo).not.toBeInTheDocument();
    expect(made.events.checkIn).not.toHaveBeenCalled();
  });

  it("refuses an undo of a check-in when the list no longer shows it, and says so", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = fakes({ members: [{ userId: "u-wes", displayName: "Walk-in Wes", rating: null }] });
    made.events.checkIn.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue({ ...beforeRound1, attendees: [...beforeRound1.attendees, attendee(wes, true, false)] });
      return Promise.resolve();
    });
    await show(made);
    fireEvent.change(screen.getByLabelText("Check in someone else"), { target: { value: "wes" } });
    click("Find");
    const found = within(await screen.findByRole("list", { name: "Members found" }));
    fireEvent.click(found.getByRole("button", { name: "Check in" }));
    const undo = await undoOf("Walk-in Wes checked in.");
    // Another phone takes his check-in back before this one's Undo is tapped.
    made.events.loadNight.mockResolvedValue(beforeRound1);
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(screen.getByRole("region", { name: "Here · 2" })).toBeInTheDocument());
    fireEvent.click(undo);
    expect(await screen.findByRole("alert")).toHaveTextContent("Walk-in WesThat changed on another phone before this got there, so nothing was written.");
    expect(made.events.undoCheckIn).not.toHaveBeenCalled();
  });

  it("pairs round 1 with the server's rule", async () => {
    const made = await show();
    const rounds = within(screen.getByRole("region", { name: "Rounds" }));
    expect(rounds.getByText("2 checked in.")).toBeInTheDocument();
    fireEvent.click(rounds.getByRole("button", { name: "Pair round 1" }));
    await waitFor(() => expect(made.functions.pairRound).toHaveBeenCalledWith("e2", 1));
    await waitFor(() => expect(made.functions.nightStatus).toHaveBeenCalledTimes(2));
  });

  it("says why the next round can't be paired yet", async () => {
    await show(fakes({ nightStatus: status({ canPair: false, checkedIn: 1, blockers: [{ kind: "too-few-players", checkedIn: 1 }] }) }));
    expect(screen.getByText("Only 1 player is checked in. Pairing needs at least 2.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Pair round/ })).toBeNull();
    // Nothing can be paired, so nobody is named for the bye, and the count is said once, not twice.
    expect(screen.queryByText("1 checked in.")).toBeNull();
  });

  it("names who sits out with the bye if the round were paired now, as the server says", async () => {
    const odd = { ...beforeRound1, attendees: [...beforeRound1.attendees, attendee(wes, true)] };
    await show(fakes({ details: odd, nightStatus: status({ checkedIn: 3, nextBye: "u-wes" }) }));
    const rounds = within(screen.getByRole("region", { name: "Rounds" }));
    expect(rounds.getByText("3 checked in. If paired now, Walk-in Wes sits out with the bye.")).toBeInTheDocument();
    expect(rounds.getByRole("button", { name: "Pair round 1" })).toBeInTheDocument();
  });

  it("shows what the server said when pairing was refused", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = fakes();
    made.functions.pairRound.mockRejectedValue(
      new FunctionError("cannot-pair", "Round 2 can't be paired yet.", { blockers: [{ kind: "unreported", boards: [3] }] }),
    );
    await show(made);
    click("Pair round 1");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Round 2 can't be paired yet.");
    expect(alert).toHaveTextContent("Board 3 has no result yet.");
  });

  // An earlier round's game sent back to no result holds the next round up, and comes with its round.
  it("names an earlier round's game that holds the next round up, and says where to set it", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const blockers: NightStatus["blockers"] = [
      { kind: "unreported", boards: [2] },
      { kind: "unreported", round: 1, boards: [3] },
    ];
    await show(fakes({ nightStatus: status({ canPair: false, roundsPaired: 2, nextRound: 3, blockers }) }));
    const rounds = within(screen.getByRole("region", { name: "Rounds" }));
    expect(rounds.getByText("Board 2 has no result yet.")).toBeInTheDocument();
    expect(rounds.getByText("Round 1: board 3 has no result. Set it again under Earlier rounds, below.")).toBeInTheDocument();
    expect(rounds.queryByRole("button", { name: /^Pair round/ })).toBeNull();
    // Two blockers of one kind are two list items: React has nothing to say about their keys.
    expect(errors).not.toHaveBeenCalled();
  });

  it("says the same when pairing is refused for an earlier round's game", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = fakes();
    made.functions.pairRound.mockRejectedValue(
      new FunctionError("cannot-pair", "Round 3 cannot be paired yet.", { blockers: [{ kind: "disputed", round: 1, boards: [1, 2] }] }),
    );
    await show(made);
    click("Pair round 1");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Round 3 cannot be paired yet.");
    expect(alert).toHaveTextContent("Round 1: boards 1 and 2 are disputed. Settle them under Earlier rounds, below.");
  });

  it("cancels the night once asked twice", async () => {
    const made = await show();
    click("Cancel the meetup");
    expect(screen.getByText("Cancel Swiss night 2? Players see that it's off.")).toBeInTheDocument();
    click("Go back");
    expect(made.organize.setNightStatus).not.toHaveBeenCalled();
    click("Cancel the meetup");
    click("Yes, cancel it");
    await waitFor(() => expect(made.organize.setNightStatus).toHaveBeenCalledWith("e2", "cancelled"));
  });

  it("puts the keyboard on the question as it appears, and back on the button that asked", async () => {
    await show();
    click("Cancel the meetup");
    // The question, not "Yes": a second Enter must not go ahead.
    expect(screen.getByText("Cancel Swiss night 2? Players see that it's off.")).toHaveFocus();
    click("Go back");
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel the meetup" })).toHaveFocus());
  });
});

describe("the results board", () => {
  const during = () => fakes({ details: duringRound1, nightStatus: status({ canPair: false, roundsPaired: 1, nextRound: 2, checkedIn: 9, blockers: [] }) });

  /** The results board's rows as they are listed: "Board 1", "Board 2". */
  const listed = () =>
    within(screen.getByRole("region", { name: "Results, round 1" }))
      .getAllByRole("listitem")
      .map((item) => item.textContent?.slice(0, 7));

  it("keeps the boards in board order, and says at the top which boards need the organizer", async () => {
    await show(during());
    const results = within(screen.getByRole("region", { name: "Results, round 1" }));
    expect(results.getByRole("status")).toHaveTextContent(
      "Needs you: 1 disputed (board 1), 1 no-show claim (board 2), 1 with no result yet (board 3).",
    );
    // A dispute and a claim come first in no list: they are named at the top and marked on the row.
    expect(listed()).toEqual(["Board 1", "Board 2", "Board 3", "Board 4"]);
    expect(row(1)).toHaveTextContent("Board 1 W Ellie Park v B Priya Raman · Needs you");
    expect(row(2)).toHaveTextContent("Board 2 W Marcus Bell v B Dee Okafor · Needs you");
    expect(row(3)).not.toHaveTextContent("Needs you");
    expect(row(1)).toHaveTextContent("Ellie Park reported 1-0. Priya Raman says: It was a draw (1/2-1/2).");
    expect(row(2)).toHaveTextContent("Marcus Bell says Dee Okafor isn't here.");
    expect(row(3)).toHaveTextContent("No result yet.");
    expect(row(4)).toHaveTextContent("Final: Kim Ito won (0-1).");
  });

  it("says a report from before reports were final at once, still waiting, is final in a few minutes, and names nobody to confirm it", async () => {
    const reported: Round = {
      number: 1,
      boards: [
        board(1, ellie, priya, { result: "1-0", status: "submitted", reportedBy: "u-ellie", reportedAt: new Date(NOW.getTime() - 90_000).toISOString() }),
        board(2, marcus, dee, { result: "0-1", status: "submitted", reportedBy: "u-dee", reportedAt: NOW.toISOString() }),
      ],
    };
    await show(fakes({ details: { ...duringRound1, rounds: [reported] }, nightStatus: status({ canPair: false, roundsPaired: 1, nextRound: 2, checkedIn: 9 }) }));
    expect(row(1)).toHaveTextContent("Reported 1-0 by Ellie Park. It is final in a few minutes, or when the next round is paired.");
    expect(row(2)).toHaveTextContent("Reported 0-1 by Dee Okafor. It is final in a few minutes");
    expect(screen.queryByText(/Waiting on the other player/)).toBeNull();
    expect(screen.queryByText(/confirm/i)).toBeNull();
  });

  describe("a dispute on a result that counts", () => {
    const disputedRound: Round = {
      number: 1,
      boards: [
        board(1, ellie, priya, { result: "1-0", status: "final", reportedBy: "u-ellie", disputedBy: "u-priya", disputedAs: "Priya Raman won (0-1)." }),
        board(2, marcus, dee, { result: "0-1", status: "final", reportedBy: "u-dee", disputedBy: "u-dee", disputedAs: "It was a draw (½-½)." }),
        board(3, wes, ana, { result: "1/2-1/2", status: "final", reportedBy: "u-ana" }),
      ],
    };
    const disputedNight: Tonight = { ...duringRound1, rounds: [disputedRound] };
    const disputed = () => fakes({ details: disputedNight, nightStatus: status({ canPair: true, roundsPaired: 1, nextRound: 2, checkedIn: 9 }) });

    it("says who says it is wrong and what they say, names it at the top, and offers It stands and Change it", async () => {
      await show(disputed());
      const results = within(screen.getByRole("region", { name: "Results, round 1" }));
      expect(results.getByRole("status")).toHaveTextContent("Needs you: 2 disputed (boards 1 and 2).");
      expect(row(1)).toHaveTextContent("Board 1 W Ellie Park v B Priya Raman · Needs you");
      expect(row(1)).toHaveTextContent("Ellie Park reported 1-0. Priya Raman says: Priya Raman won (0-1). It counts as it is until you settle it.");
      expect(row(2)).toHaveTextContent("Dee Okafor reported 0-1. Dee Okafor says their own report is wrong: It was a draw (½-½).");
      expect(row(1).querySelector(".game-mark")).toHaveTextContent("1-0 disputed");
      expect(results.getByText("A dimmed score is disputed: it counts as it is until you settle it.")).toBeInTheDocument();
      expect(within(row(1)).getAllByRole("button").map((b) => b.textContent)).toEqual(["It stands", "Change it"]);
      // A result nobody disputes is as before.
      expect(row(3)).not.toHaveTextContent("Needs you");
      expect(within(row(3)).getByRole("button", { name: "Correct it" })).toBeInTheDocument();
    });

    it("keeps the result with It stands", async () => {
      const made = disputed();
      made.organize.settleDispute.mockImplementationOnce(() => {
        made.events.loadNight.mockResolvedValue({
          ...disputedNight,
          rounds: [{ ...disputedRound, boards: disputedRound.boards.map((b) => (b.board === 1 ? { ...b, disputedBy: null, disputedAs: null } : b)) }],
        });
        return Promise.resolve();
      });
      await show(made);
      click("It stands", row(1));
      await waitFor(() => expect(made.organize.settleDispute).toHaveBeenCalledWith("g1"));
      await waitFor(() => expect(row(1)).toHaveTextContent("Final: Ellie Park won (1-0)."));
      expect(row(1)).not.toHaveTextContent("Needs you");
      expect(made.organize.setResult).not.toHaveBeenCalled();
    });

    it("changes it with Change it, and Undo puts the report back, disputed again", async () => {
      const made = disputed();
      const board1At = (more: Partial<Board>): Tonight => ({
        ...disputedNight,
        rounds: [{ ...disputedRound, boards: disputedRound.boards.map((b) => (b.board === 1 ? { ...b, ...more } : b)) }],
      });
      made.organize.setResult.mockImplementationOnce(() => {
        made.events.loadNight.mockResolvedValue(board1At({ result: "0-1", disputedBy: null, disputedAs: null }));
        return Promise.resolve();
      });
      made.organize.restoreReport.mockImplementationOnce(() => {
        made.events.loadNight.mockResolvedValue(disputedNight);
        return Promise.resolve();
      });
      await show(made);
      click("Change it", row(1));
      fireEvent.click(within(row(1)).getByRole("button", { name: "Priya won 0-1" }));
      await waitFor(() => expect(made.organize.setResult).toHaveBeenCalledWith("g1", "0-1", { status: "final", result: "1-0" }));
      await waitFor(() => expect(row(1)).toHaveTextContent("Final: Priya Raman won (0-1)."));
      clock = new Date(NOW.getTime() + 3_000);
      await waitFor(() => expect(within(row(1)).getByRole("button", { name: "Undo" })).toBeEnabled(), { timeout: 3_000 });
      click("Undo", row(1));
      // The report and its dispute, as the database still has them: not a plain correction back.
      await waitFor(() => expect(made.organize.restoreReport).toHaveBeenCalledWith("g1", "0-1"));
      await waitFor(() => expect(row(1)).toHaveTextContent("Priya Raman says: Priya Raman won (0-1)."));
    });

    it("opens the earlier rounds, saying how many are disputed, when a dispute is about one of them", async () => {
      const round2: Round = { number: 2, boards: [{ ...board(1, wes, sam), gameId: "g21" }] };
      await show(fakes({ details: { ...disputedNight, rounds: [disputedRound, round2] } }));
      const fold = screen.getByText("Earlier rounds: 2 disputed, needs you").closest("details")!;
      expect(fold).toHaveAttribute("open");
      expect(within(screen.getByRole("region", { name: "Results, round 1" })).getAllByRole("button", { name: "It stands" })).toHaveLength(2);
    });
  });

  describe("a result that can still change (rule 3)", () => {
    /** Round 1 with a result waiting, one disputed, a claim, one with no result and one final. */
    const unsettledRound: Round = {
      ...busyRound,
      boards: busyRound.boards.map((b) =>
        b.board === 3 ? { ...b, result: "0-1" as const, status: "submitted" as const, reportedBy: "u-ana", reportedAt: new Date(NOW.getTime() - 90_000).toISOString() } : b,
      ),
    };
    const unsettledNight: Tonight = { ...duringRound1, night: { ...duringRound1.night, confirmWindowSeconds: 180 }, rounds: [unsettledRound] };
    const unsettled = () => fakes({ details: unsettledNight, nightStatus: status({ canPair: false, roundsPaired: 1, nextRound: 2, checkedIn: 9 }) });
    const mark = (n: number) => row(n).querySelector(".game-mark");

    it("dims its score, with a dashed word that says why, and says once what a dimmed score is", async () => {
      await show(unsettled());
      // Waiting: reported, inside its window. Disputed: the other player said it's wrong.
      expect(mark(3)).toHaveTextContent("0-1 waiting");
      expect(mark(3)?.querySelector(".game-mark-score")).toHaveTextContent("0-1");
      expect(mark(3)?.querySelector(".game-mark-tag")).toHaveTextContent(/^waiting$/);
      expect(mark(1)).toHaveTextContent("1-0 disputed");
      // The row's own words say it, the countdown with them, so the mark is for the eye only.
      expect(mark(3)).toHaveAttribute("aria-hidden", "true");
      expect(row(3)).toHaveTextContent("Reported 0-1 by Ana Silva. It is final in a few minutes, or when the next round is paired.");
      // A claim, a game with no result and a final one have no mark.
      expect(mark(2)).toBeNull();
      expect(mark(4)).toBeNull();
      const results = within(screen.getByRole("region", { name: "Results, round 1" }));
      expect(results.getByText("A dimmed score is disputed: it counts as it is until you settle it.")).toHaveClass(
        "small",
        "muted",
      );
      // Every choice is still there for the waiting game.
      expect(within(row(3)).getAllByRole("button").map((button) => button.textContent)).toEqual([
        "Walk-in won 1-0",
        "Draw ½-½",
        "Ana won 0-1",
        "Someone didn't play",
      ]);
    });

    it("says nothing about dimmed scores when every result is final or missing", async () => {
      const plain: Round = { number: 1, boards: [board(1, ellie, priya), board(2, sam, kim, { result: "0-1", status: "final" })] };
      await show(fakes({ details: { ...duringRound1, rounds: [plain] } }));
      expect(document.querySelector(".game-mark")).toBeNull();
      expect(screen.queryByText(/A dimmed score/)).toBeNull();
    });

    it("loses its mark once the organizer sets it, and Undo puts the player's report back as it was", async () => {
      const made = unsettled();
      const board3At = (more: Partial<Board>): Tonight => ({
        ...unsettledNight,
        rounds: [{ ...unsettledRound, boards: unsettledRound.boards.map((b) => (b.board === 3 ? { ...b, ...more } : b)) }],
      });
      made.organize.setResult.mockImplementationOnce(() => {
        made.events.loadNight.mockResolvedValue(board3At({ result: "1-0", status: "final" }));
        return Promise.resolve();
      });
      // The database puts back what it still has: Ana's report, by her, at the time she made it.
      made.organize.restoreReport.mockImplementationOnce(() => {
        made.events.loadNight.mockResolvedValue(unsettledNight);
        return Promise.resolve();
      });
      await show(made);
      fireEvent.click(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
      // Written only if the game is still the report the screen showed.
      await waitFor(() => expect(made.organize.setResult).toHaveBeenCalledWith("g3", "1-0", { status: "submitted", result: "0-1" }));
      await waitFor(() => expect(row(3)).toHaveTextContent("Final: Walk-in Wes won (1-0)."));
      expect(mark(3)).toBeNull();
      expect(within(row(3)).getByRole("status")).toHaveTextContent("Board 3 set to 1-0.");
      clock = new Date(NOW.getTime() + 3_000);
      await waitFor(() => expect(within(row(3)).getByRole("button", { name: "Undo" })).toBeEnabled(), { timeout: 3_000 });
      click("Undo", row(3));
      // Guarded by the result this screen set; not sent back to no result, which would retire the report.
      await waitFor(() => expect(made.organize.restoreReport).toHaveBeenCalledWith("g3", "1-0"));
      expect(made.organize.reopenGame).not.toHaveBeenCalled();
      // Who reported, what they said, and when its window ends: as before the tap.
      await waitFor(() => expect(row(3)).toHaveTextContent("Reported 0-1 by Ana Silva. It is final in a few minutes"));
      expect(mark(3)).toHaveTextContent("0-1 waiting");
      expect(within(row(3)).queryByRole("status")).toBeNull();
    });

    it("puts a dispute back too, when Undo takes back the result that settled it", async () => {
      const made = unsettled();
      const board1At = (more: Partial<Board>): Tonight => ({
        ...unsettledNight,
        rounds: [{ ...unsettledRound, boards: unsettledRound.boards.map((b) => (b.board === 1 ? { ...b, ...more } : b)) }],
      });
      made.organize.setResult.mockImplementationOnce(() => {
        made.events.loadNight.mockResolvedValue(board1At({ result: "1/2-1/2", status: "final" }));
        return Promise.resolve();
      });
      made.organize.restoreReport.mockImplementationOnce(() => {
        made.events.loadNight.mockResolvedValue(unsettledNight);
        return Promise.resolve();
      });
      await show(made);
      fireEvent.click(within(row(1)).getByRole("button", { name: "Draw ½-½" }));
      await waitFor(() => expect(made.organize.setResult).toHaveBeenCalledWith("g1", "1/2-1/2", { status: "flagged", result: "1-0" }));
      await waitFor(() => expect(row(1)).toHaveTextContent("Final: a draw (½-½)."));
      clock = new Date(NOW.getTime() + 3_000);
      await waitFor(() => expect(within(row(1)).getByRole("button", { name: "Undo" })).toBeEnabled(), { timeout: 3_000 });
      click("Undo", row(1));
      await waitFor(() => expect(made.organize.restoreReport).toHaveBeenCalledWith("g1", "1/2-1/2"));
      await waitFor(() => expect(row(1)).toHaveTextContent("Ellie Park reported 1-0. Priya Raman says: It was a draw (1/2-1/2)."));
      expect(mark(1)).toHaveTextContent("1-0 disputed");
    });

    it("says so, and writes nothing, when the report can no longer be put back", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const made = unsettled();
      made.organize.setResult.mockImplementationOnce(() => {
        made.events.loadNight.mockResolvedValue({
          ...unsettledNight,
          rounds: [{ ...unsettledRound, boards: unsettledRound.boards.map((b) => (b.board === 3 ? { ...b, result: "1-0" as const, status: "final" as const } : b)) }],
        });
        return Promise.resolve();
      });
      made.organize.restoreReport.mockRejectedValue(new StaleError());
      await show(made);
      fireEvent.click(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
      await waitFor(() => expect(row(3)).toHaveTextContent("Final: Walk-in Wes won (1-0)."));
      clock = new Date(NOW.getTime() + 3_000);
      await waitFor(() => expect(within(row(3)).getByRole("button", { name: "Undo" })).toBeEnabled(), { timeout: 3_000 });
      click("Undo", row(3));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Round 1, board 3That changed on another phone before this got there, so nothing was written.",
      );
      expect(made.organize.reopenGame).not.toHaveBeenCalled();
    });
  });

  it("says every board when none has a result yet, rather than listing them all", async () => {
    const fresh: Round = { number: 1, boards: [board(1, ellie, priya), board(2, marcus, dee), board(3, wes, ana), board(4, lee, null, { result: "+/-", status: "final" })] };
    await show(fakes({ details: { ...duringRound1, rounds: [fresh] } }));
    expect(within(screen.getByRole("region", { name: "Results, round 1" })).getByRole("status")).toHaveTextContent(
      "Needs you: 3 with no result yet (every board).",
    );
  });

  /** The night once the organizer has entered a result on board 3. */
  const withBoard3 = (result: Board["result"]): Tonight => ({
    ...duringRound1,
    rounds: [{ ...busyRound, boards: busyRound.boards.map((b) => (b.board === 3 ? { ...b, result, status: "final" as const } : b)) }],
  });
  /** The organizer enters Walk-in Wes's win on board 3, a table with no phone, and the screen shows it. */
  async function setBoard3(made: ReturnType<typeof during>) {
    made.organize.setResult.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue(withBoard3("1-0"));
      return Promise.resolve();
    });
    await show(made);
    fireEvent.click(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
    await waitFor(() => expect(row(3)).toHaveTextContent("Final: Walk-in Wes won (1-0)."));
    await waitFor(() => expect(made.organize.loadNight).toHaveBeenCalledTimes(2));
  }
  /** "Undo" on board 3, once it has waited the moment it waits before it can be tapped. */
  async function undoBoard3() {
    clock = new Date(NOW.getTime() + 3_000);
    await waitFor(() => expect(within(row(3)).getByRole("button", { name: "Undo" })).toBeEnabled(), { timeout: 3_000 });
    click("Undo", row(3));
  }

  it("keeps a row where it is once its result is set, and a second tap on the same spot writes nothing", async () => {
    const made = during();
    await setBoard3(made);
    // Board 3 is final now, and still third: nothing slid up under the organizer's finger.
    expect(listed()).toEqual(["Board 1", "Board 2", "Board 3", "Board 4"]);
    // Where the choices were is the line with "Undo", which can't be tapped yet: a second tap from
    // an organizer not sure the first one took neither sets another result nor takes this one back.
    const undo = within(row(3)).getByRole("button", { name: "Undo" });
    expect(undo).toBeDisabled();
    fireEvent.click(undo);
    expect(made.organize.reopenGame).not.toHaveBeenCalled();
    expect(made.organize.setResult).toHaveBeenCalledTimes(1);
  });

  it("says what was set where the tap was, with Undo, which sends the game back to no result", async () => {
    const made = during();
    made.organize.reopenGame.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue(duringRound1);
      return Promise.resolve();
    });
    await setBoard3(made);
    // Read out once, as a status; and in the place of "Correct it" while it is up.
    expect(within(row(3)).getByRole("status")).toHaveTextContent("Board 3 set to 1-0.");
    expect(within(row(3)).queryByRole("button", { name: "Correct it" })).toBeNull();
    await undoBoard3();
    // An ordinary guarded write: only if the game is still as this screen set it.
    await waitFor(() => expect(made.organize.reopenGame).toHaveBeenCalledWith("g3", { status: "final", result: "1-0" }));
    await waitFor(() => expect(row(3)).toHaveTextContent("No result yet."));
    expect(within(row(3)).queryByRole("status")).toBeNull();
  });

  it("takes the line away after about ten seconds, with Correct it in its place", async () => {
    const made = during();
    await setBoard3(made);
    clock = new Date(NOW.getTime() + 11_000);
    await waitFor(() => expect(within(row(3)).queryByRole("status")).toBeNull(), { timeout: 3_000 });
    expect(within(row(3)).getByRole("button", { name: "Correct it" })).toBeInTheDocument();
  });

  it("writes nothing for an undo when another phone changed the game meanwhile, and says so", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = during();
    made.organize.reopenGame.mockRejectedValue(new StaleError());
    await setBoard3(made);
    await undoBoard3();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Round 1, board 3That changed on another phone before this got there, so nothing was written.",
    );
  });

  it("writes nothing for an undo once another phone has paired the next round on the result, and says why", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = during();
    made.organize.reopenGame.mockRejectedValue(new PairedOnError());
    await setBoard3(made);
    await undoBoard3();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Round 1, board 3The next round has been paired on this result since, so it stays. If it's wrong, correct it under Earlier rounds.",
    );
    // Not taken for a lost connection.
    expect(screen.getByRole("alert")).not.toHaveTextContent("Check your connection");
  });

  it("offers no Undo on a first result once the next round is paired on it, only Correct it", async () => {
    const made = during();
    await setBoard3(made);
    // Round 2 is paired while the line is up: the page looks again, and round 1 is an earlier round.
    const round2: Round = { number: 2, boards: [{ ...board(1, wes, sam), gameId: "g21" }] };
    made.events.loadNight.mockResolvedValue({ ...withBoard3("1-0"), rounds: [withBoard3("1-0").rounds[0]!, round2] });
    fireEvent.click(screen.getByRole("button", { name: "Look again", hidden: true }));
    await waitFor(() => expect(screen.getByRole("region", { name: "Results, round 2" })).toBeInTheDocument());
    // Round 1's dispute opens the fold by itself, and its summary says so.
    expect(screen.getByText("Earlier rounds: 1 disputed, needs you").closest("details")).toHaveAttribute("open");
    const earlier = within(screen.getByRole("region", { name: "Results, round 1" }));
    const board3 = earlier.getAllByRole("listitem").find((item) => item.textContent?.startsWith("Board 3 "))!;
    expect(board3).toHaveTextContent("Final: Walk-in Wes won (1-0).");
    expect(within(board3).queryByRole("button", { name: "Undo" })).toBeNull();
    expect(within(board3).getByRole("button", { name: "Correct it" })).toBeInTheDocument();
    expect(made.organize.reopenGame).not.toHaveBeenCalled();
  });

  it("closes on the result a game has when that is tapped again while correcting, and writes nothing", async () => {
    const made = during();
    await show(made);
    click("Correct it", row(4));
    // Board 4 stands at Kim Ito's win: tapping that again writes nothing, and there is nothing to change.
    expect(within(row(4)).getByRole("button", { name: "Kim won 0-1" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(row(4)).getByRole("button", { name: "Kim won 0-1" }));
    expect(made.organize.setResult).not.toHaveBeenCalled();
    expect(within(row(4)).getAllByRole("button").map((button) => button.textContent)).toEqual(["Correct it"]);
    await waitFor(() => expect(document.activeElement).toBe(within(row(4)).getByRole("button", { name: "Correct it" })));
  });

  it("says what a correction changed, with Undo, which puts back the result it had", async () => {
    const made = during();
    const boardsAt = (result: Board["result"]) => busyRound.boards.map((b) => (b.board === 4 ? { ...b, result } : b));
    made.organize.setResult
      .mockImplementationOnce(() => {
        made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [{ ...busyRound, boards: boardsAt("1-0") }] });
        return Promise.resolve();
      })
      .mockImplementationOnce(() => {
        made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [{ ...busyRound, boards: boardsAt("0-1") }] });
        return Promise.resolve();
      });
    await show(made);
    click("Correct it", row(4));
    fireEvent.click(within(row(4)).getByRole("button", { name: "Sam won 1-0" }));
    await waitFor(() => expect(row(4)).toHaveTextContent("Final: Sam Lee won (1-0)."));
    // Once corrected, the row closes on its new result, with the line and its Undo
    // where "Correct it" will be.
    expect(within(row(4)).getByRole("status")).toHaveTextContent("Board 4 changed to 1-0.");
    expect(within(row(4)).getAllByRole("button").map((button) => button.textContent)).toEqual(["Undo"]);
    clock = new Date(NOW.getTime() + 3_000);
    await waitFor(() => expect(within(row(4)).getByRole("button", { name: "Undo" })).toBeEnabled(), { timeout: 3_000 });
    click("Undo", row(4));
    // The result it had, guarded by the one this screen set: not back to no result.
    await waitFor(() => expect(made.organize.setResult).toHaveBeenLastCalledWith("g4", "0-1", { status: "final", result: "1-0" }));
    expect(made.organize.reopenGame).not.toHaveBeenCalled();
    await waitFor(() => expect(row(4)).toHaveTextContent("Final: Kim Ito won (0-1)."));
    await waitFor(() => expect(document.activeElement).toBe(within(row(4)).getByRole("button", { name: "Correct it" })));
  });

  it("works a closed night's table out again after a correction's Undo too", async () => {
    const made = fakes({
      nights: [night("closed")],
      details: { ...duringRound1, night: night("closed"), rounds: [settledRound], final: [] },
    });
    const boardsAt = (result: Board["result"]) => settledRound.boards.map((b) => (b.board === 4 ? { ...b, result } : b));
    made.organize.setResult
      .mockImplementationOnce(() => {
        made.events.loadNight.mockResolvedValue({ ...duringRound1, night: night("closed"), rounds: [{ ...settledRound, boards: boardsAt("1-0") }], final: [] });
        return Promise.resolve();
      })
      .mockImplementationOnce(() => {
        made.events.loadNight.mockResolvedValue({ ...duringRound1, night: night("closed"), rounds: [{ ...settledRound, boards: boardsAt("0-1") }], final: [] });
        return Promise.resolve();
      });
    await show(made);
    fireEvent.click(screen.getByText("Correct a result"));
    click("Correct it", row(4));
    fireEvent.click(within(row(4)).getByRole("button", { name: "Sam won 1-0" }));
    await waitFor(() => expect(within(row(4)).getByRole("status")).toHaveTextContent("Board 4 changed to 1-0."));
    expect(made.functions.recomputeStandings).toHaveBeenCalledTimes(1);
    clock = new Date(NOW.getTime() + 3_000);
    await waitFor(() => expect(within(row(4)).getByRole("button", { name: "Undo" })).toBeEnabled(), { timeout: 3_000 });
    click("Undo", row(4));
    await waitFor(() => expect(made.functions.recomputeStandings).toHaveBeenCalledTimes(2));
    expect(made.organize.setResult).toHaveBeenLastCalledWith("g4", "0-1", { status: "final", result: "1-0" });
  });

  it("settles a dispute by setting the result, only if it is still the dispute the screen showed", async () => {
    const made = await show(during());
    fireEvent.click(within(row(1)).getByRole("button", { name: "Draw ½-½" }));
    await waitFor(() => expect(made.organize.setResult).toHaveBeenCalledWith("g1", "1/2-1/2", { status: "flagged", result: "1-0" }));
  });

  it("enters the result for a table with no phone", async () => {
    const made = await show(during());
    fireEvent.click(within(row(3)).getByRole("button", { name: "Ana won 0-1" }));
    await waitFor(() => expect(made.organize.setResult).toHaveBeenCalledWith("g3", "0-1", { status: "pending", result: null }));
  });

  it("names who won in each choice by first name, in board order, and marks the colours on the game line", async () => {
    await show(during());
    // Board 3 is Walk-in Wes (White) v Ana Silva (Black).
    expect(row(3)).toHaveTextContent("Board 3 W Walk-in Wes v B Ana Silva");
    expect(within(row(3)).getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Walk-in won 1-0",
      "Draw ½-½",
      "Ana won 0-1",
      "Someone didn't play",
    ]);
    // A final result says who won too, and its choices under "Correct it" are the same three.
    expect(row(4)).toHaveTextContent("Board 4 W Sam Lee v B Kim ItoFinal: Kim Ito won (0-1).");
    click("Correct it", row(4));
    expect(within(row(4)).getByRole("button", { name: "Sam won 1-0" })).toBeInTheDocument();
    expect(within(row(4)).getByRole("button", { name: "Kim won 0-1" })).toBeInTheDocument();
  });

  it("uses full names on the choices when the two players share a first name", async () => {
    const namesakes: Round = { number: 1, boards: [board(1, player("u-c1", "Chris Murphy"), player("u-c2", "Chris Morgan"))] };
    await show(fakes({ details: { ...duringRound1, rounds: [namesakes] } }));
    expect(within(row(1)).getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Chris Murphy won 1-0",
      "Draw ½-½",
      "Chris Morgan won 0-1",
      "Someone didn't play",
    ]);
  });

  it("records a forfeit apart from the played results, in words that say who did not play", async () => {
    const made = await show(during());
    // A forfeit is not among the three played results: it is a tap further, and a whole sentence.
    expect(within(row(3)).queryByRole("button", { name: /forfeit/ })).toBeNull();
    click("Someone didn't play", row(3));
    expect(row(3)).toHaveTextContent("A game that wasn't played gives its point without moving anyone's rating.");
    expect(within(row(3)).getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Walk-in won 1-0",
      "Draw ½-½",
      "Ana won 0-1",
      "Walk-in wins by forfeit: Ana did not play",
      "Ana wins by forfeit: Walk-in did not play",
      "Neither played: nobody scores",
      "It was played after all",
    ]);
    // Through the same guarded write as any result: only if the game is still as the screen showed it.
    click("Ana wins by forfeit: Walk-in did not play", row(3));
    await waitFor(() => expect(made.organize.setResult).toHaveBeenCalledWith("g3", "-/+", { status: "pending", result: null }));
  });

  it("says a forfeit is one once it is set, and what was set, with Undo", async () => {
    const made = during();
    made.organize.setResult.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue(withBoard3("+/-"));
      return Promise.resolve();
    });
    await show(made);
    click("Someone didn't play", row(3));
    click("Walk-in wins by forfeit: Ana did not play", row(3));
    await waitFor(() => expect(row(3)).toHaveTextContent("Final: Walk-in Wes wins by forfeit: Ana Silva did not play."));
    expect(within(row(3)).getByRole("status")).toHaveTextContent("Board 3 set to 1-0 by forfeit.");
  });

  it("corrects a played result to a game nobody played, and back", async () => {
    const made = await show(during());
    click("Correct it", row(4));
    click("Someone didn't play", row(4));
    click("Neither played: nobody scores", row(4));
    await waitFor(() => expect(made.organize.setResult).toHaveBeenCalledWith("g4", "-/-", { status: "final", result: "0-1" }));
    // "It was played after all" puts the forfeits away again; nothing is written by it.
    await waitFor(() => expect(within(row(4)).getByRole("button", { name: "It was played after all" })).toBeEnabled());
    click("It was played after all", row(4));
    expect(within(row(4)).queryByRole("button", { name: /forfeit/ })).toBeNull();
    expect(made.organize.setResult).toHaveBeenCalledTimes(1);
  });

  it("says so when someone marked as left has a game with no result, and points at the board", async () => {
    const made = during();
    const gone = (userId: string): Tonight => ({
      ...duringRound1,
      attendees: duringRound1.attendees.map((person) => (person.userId === userId ? { ...person, checkedIn: false, leftAfterRound: 1 } : person)),
    });
    made.events.undoCheckIn.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue(gone("u-wes"));
      return Promise.resolve();
    });
    await show(made);
    // Walk-in Wes is on board 3, which nobody has reported.
    click("Mark as left: Walk-in Wes");
    // Where the tap was, for the ten seconds; then on the list of who left, and on the board itself.
    expect(await screen.findByText("Walk-in Wes marked as left. Board 3 still has no result.")).toHaveAttribute("role", "status");
    const here = within(screen.getByRole("region", { name: /^Here · / }));
    expect(
      await here.findByText("Walk-in Wes left before board 3 had a result. Set it under Results, round 1: a forfeit if the game wasn't played."),
    ).toBeInTheDocument();
    expect(row(3)).toHaveTextContent("Walk-in Wes has left. If this game wasn't played, it's a forfeit: \"Someone didn't play\", below.");
    // Nobody is told anything about a board that is settled.
    expect(row(4)).not.toHaveTextContent("has left");
  });

  it("says only that someone left when their game already has its result", async () => {
    const made = during();
    made.events.undoCheckIn.mockImplementationOnce(() => {
      const attendees = duringRound1.attendees.map((person) => (person.userId === "u-sam" ? { ...person, checkedIn: false, leftAfterRound: 1 } : person));
      made.events.loadNight.mockResolvedValue({ ...duringRound1, attendees });
      return Promise.resolve();
    });
    await show(made);
    // Sam Lee's game on board 4 is final.
    click("Mark as left: Sam Lee");
    expect(await screen.findByText("Sam Lee marked as left.")).toBeInTheDocument();
    expect(screen.queryByText(/left before board/)).toBeNull();
  });

  it("says when another phone got there first, writes nothing, and shows the game as it is now", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = during();
    made.organize.setResult.mockRejectedValue(new StaleError());
    await show(made);
    fireEvent.click(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That changed on another phone before this got there, so nothing was written. Here it is as it stands now.",
    );
    await waitFor(() => expect(made.organize.loadNight).toHaveBeenCalledTimes(2));
  });

  it("upholds or rejects a no-show claim", async () => {
    const made = await show(during());
    fireEvent.click(within(row(2)).getByRole("button", { name: "Uphold: Marcus Bell wins by forfeit" }));
    await waitFor(() => expect(made.organize.settleClaim).toHaveBeenCalledWith("c1", true));
    await waitFor(() => expect(within(row(2)).getByRole("button", { name: "Reject the claim" })).toBeEnabled());
    fireEvent.click(within(row(2)).getByRole("button", { name: "Reject the claim" }));
    await waitFor(() => expect(made.organize.settleClaim).toHaveBeenCalledWith("c1", false));
  });

  it("corrects a final result, or sends it back so the players report again", async () => {
    const made = await show(during());
    expect(within(row(4)).queryByRole("button", { name: / won \d/ })).toBeNull();
    click("Correct it", row(4));
    expect(row(4)).toHaveTextContent("A changed result works everyone's ratings out again.");
    click("Send back to no result, so they report again", row(4));
    await waitFor(() => expect(made.organize.reopenGame).toHaveBeenCalledWith("g4", { status: "final", result: "0-1" }));
  });

  it("offers no sending back for an earlier round's game: its players can't report it again, so its result is only set", async () => {
    // Round 1 is settled and round 2 is paired: players' screens show round 2 only.
    const settledRound: Round = { number: 1, boards: [board(1, ellie, priya, { result: "1-0", status: "final" })] };
    const latestRound: Round = { number: 2, boards: [{ ...board(1, priya, ellie, { result: "0-1", status: "final" }), gameId: "g21" }] };
    const made = await show(fakes({ details: { ...duringRound1, rounds: [settledRound, latestRound] } }));
    // The latest round's game can still be sent back, for its players to report again.
    const latest = within(screen.getByRole("region", { name: "Results, round 2" }));
    fireEvent.click(latest.getByRole("button", { name: "Correct it" }));
    expect(latest.getByRole("button", { name: "Send back to no result, so they report again" })).toBeInTheDocument();
    // The earlier round's can't: only its result is set, by the same choices.
    fireEvent.click(screen.getByText("Earlier rounds, to correct"));
    const earlier = within(screen.getByRole("region", { name: "Results, round 1" }));
    fireEvent.click(earlier.getByRole("button", { name: "Correct it" }));
    expect(earlier.queryByRole("button", { name: /^Send back/ })).toBeNull();
    fireEvent.click(earlier.getByRole("button", { name: "Priya won 0-1" }));
    await waitFor(() => expect(made.organize.setResult).toHaveBeenCalledWith("g1", "0-1", { status: "final", result: "1-0" }));
  });

  it("says under each game an organizer settled who did it and when, in the club's time", async () => {
    const made = during();
    // 7:12 and 7:20 PM in Rookwood, the night of NOW.
    made.organize.loadSettled.mockResolvedValue(
      new Map<string, Settled>([
        ["g4", { gameId: "g4", action: { kind: "result", result: "0-1" }, by: "Priya Raman", at: "2026-11-21T00:12:00Z" }],
        ["g3", { gameId: "g3", action: { kind: "claim", upheld: false }, by: "Marcus Bell", at: "2026-11-21T00:20:00Z" }],
      ]),
    );
    await show(made);
    expect(made.organize.loadSettled).toHaveBeenCalledWith(["g1", "g2", "g3", "g4"]);
    expect(row(4)).toHaveTextContent("Final: Kim Ito won (0-1).Set to 0-1 by Priya Raman at 7:12 PM.");
    expect(row(3)).toHaveTextContent("No result yet.Claim rejected by Marcus Bell at 7:20 PM.");
    expect(row(1)).not.toHaveTextContent(/ by .* at /);
  });

  it("shows the board without who settled what when the audit log can't be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = during();
    made.organize.loadSettled.mockRejectedValue(new Error("permission denied"));
    await show(made);
    expect(row(4)).toHaveTextContent("Final: Kim Ito won (0-1).");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["still being played", board(1, ellie, priya)],
    ["disputed", board(1, ellie, priya, { result: "1-0", status: "flagged", reportedBy: ellie.userId })],
    ["waiting on a no-show claim", board(1, ellie, priya, { noShowClaim: { id: "c1", claimedBy: ellie.userId, absentUserId: priya.userId } })],
    ["disputed with a no-show claim", board(1, ellie, priya, { result: "1-0", status: "flagged", noShowClaim: { id: "c1", claimedBy: ellie.userId, absentUserId: priya.userId } })],
    ["a bye", board(1, ellie, null, { result: "+/-", status: "final" })],
    ["a requested bye", board(1, ellie, null, { result: "1/2-1/2", status: "final" })],
  ])("waits for the first result when the only game is %s", async (_, game) => {
    const made = during();
    made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [{ number: 1, boards: [game] }] });
    await show(made);
    openMore();
    expect(screen.getByText("The table starts when the first result is in.")).toBeVisible();
    expect(screen.queryByRole("table", { hidden: true })).toBeNull();
    expect(screen.queryByText("Standings so far")).toBeNull();
    expect(screen.queryByText(/^W won, D drew/)).toBeNull();
    expect(screen.queryByText(/A reported result counts as it stands/)).toBeNull();
    expect(screen.queryByText(/^Ties go first to/)).toBeNull();
  });

  it.each([
    ["a reported win", board(1, ellie, priya, { result: "1-0", status: "submitted", reportedBy: ellie.userId })],
    ["a reported draw", board(1, ellie, priya, { result: "1/2-1/2", status: "submitted", reportedBy: ellie.userId })],
    ["a double forfeit", board(1, ellie, priya, { result: "-/-", status: "final" })],
  ])("shows the folded table as soon as %s counts", async (_, game) => {
    const made = during();
    made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [{ number: 1, boards: [game] }] });
    await show(made);
    expect(screen.queryByText("The table starts when the first result is in.")).toBeNull();
    openMore();
    const summary = screen.getByText("Standings so far", { selector: "summary" });
    expect(summary.closest("details")).not.toHaveAttribute("open");
    fireEvent.click(summary);
    const region = screen.getByRole("region", { name: "Standings so far" });
    expect(region).toContainElement(screen.getByRole("table"));
    expect(within(region).getByRole("heading", { name: "Standings so far" })).toHaveClass("visually-hidden");
    if (game.status === "submitted") {
      expect(within(region).getByText("Results waiting: a dashed mark and dimmed points can still change.")).toBeVisible();
    } else {
      expect(within(region).queryByText(/^Results waiting:/)).toBeNull();
    }
  });

  it("replaces the waiting line after the organizer sets the first result", async () => {
    const made = during();
    const firstRound = (game: Board): Tonight => ({ ...duringRound1, rounds: [{ number: 1, boards: [game] }] });
    made.events.loadNight.mockResolvedValue(firstRound(board(1, ellie, priya)));
    await show(made);
    openMore();
    expect(screen.getByText("The table starts when the first result is in.")).toBeVisible();
    made.events.loadNight.mockResolvedValue(firstRound(board(1, ellie, priya, { result: "1-0", status: "final" })));
    click("Ellie won 1-0", row(1));
    await screen.findByText("Standings so far", { selector: "summary" });
    expect(made.organize.setResult).toHaveBeenCalledWith("g1", "1-0", { status: "pending", result: null });
    expect(screen.queryByText("The table starts when the first result is in.")).toBeNull();
    fireEvent.click(screen.getByText("Standings so far", { selector: "summary" }));
    expect(screen.getByRole("table")).toBeVisible();
  });

  it("shows the standings so far, from the results in so far", async () => {
    await show(during());
    fireEvent.click(screen.getByText("Standings so far", { selector: "summary" }));
    // The table has the name it has on every screen while the night is played; the fold's row says
    // it on the screen, so the table's own heading is there for a screen reader only.
    const region = screen.getByRole("region", { name: "Standings so far" });
    expect(within(region).getByRole("heading", { level: 2, name: "Standings so far" })).toHaveClass("visually-hidden");
    const table = within(region);
    // Board 4 is final (Kim Ito won with Black) and Lee Chen has the bye: a point each.
    const rows = table.getAllByRole("row").map((row) => row.textContent);
    expect(rows.slice(1, 3).join(" ")).toContain("Kim Ito");
    expect(rows.slice(1, 3).join(" ")).toContain("Lee Chen");
  });

  it("warns before closing that a night in no season counts toward no season table", async () => {
    const made = during();
    made.organize.loadNight.mockResolvedValue({ ...night("open"), seasonId: null });
    await show(made);
    const note = screen.getByRole("note", { name: "No season" });
    expect(note).toHaveTextContent("This meetup is in no season");
    expect(within(note).getByRole("link", { name: "Put it in a season" })).toHaveAttribute("href", "/organize/nights/e2/edit");
  });

  it("says nothing about the season when the night is in one", async () => {
    await show(during());
    expect(screen.queryByRole("note", { name: "No season" })).toBeNull();
  });

  it("folds away who said they're coming once round 1 is paired, with check-in still a tap away", async () => {
    const made = during();
    const late = { userId: "u-late", displayName: "Late Lou", rating: 900, signedUp: true, checkedIn: false };
    made.events.loadNight.mockResolvedValue({ ...duringRound1, attendees: [...duringRound1.attendees, late] });
    await show(made);
    const folded = screen.getByText("Said they're coming, not here · 1");
    expect(folded.closest("details")).not.toHaveAttribute("open");
    fireEvent.click(folded);
    const row = screen.getByText("Late Lou (900)").closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: "Check in" }));
    await waitFor(() => expect(made.events.checkIn).toHaveBeenCalledWith("e2", "u-late"));
  });

  it("offers no cancelling once a round is paired: the night is closed instead", async () => {
    await show(during());
    expect(screen.queryByRole("button", { name: "Cancel the meetup" })).toBeNull();
    expect(screen.getByRole("link", { name: "Change it" })).toBeInTheDocument();
  });

  it("offers no undo for a round somebody has played on", async () => {
    await show(during());
    expect(screen.queryByRole("button", { name: /^Undo the pairing/ })).toBeNull();
  });

  it("takes back a round nobody has played on, for a late arrival", async () => {
    const untouched: Round = { number: 1, boards: [board(1, ellie, priya), board(2, marcus, null, { result: "+/-", status: "final" })] };
    const made = await show(fakes({ details: { ...duringRound1, rounds: [untouched] } }));
    click("Undo the pairing, for a late arrival");
    click("Yes, undo the pairing");
    await waitFor(() => expect(made.functions.unpairRound).toHaveBeenCalledWith("e2", 1));
  });

  /** The night with round 1 settled: the next round can be paired, and the night can close. */
  const settled = () => {
    const made = during();
    made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [settledRound] });
    return made;
  };

  /** The sheet that asks before the night closes. */
  const closeSheet = () => screen.getByRole("alertdialog");

  it("closes the night once asked twice, the second time in a sheet from the bottom of the screen", async () => {
    const made = await show(settled());
    expect(screen.getByText(/Ratings don't wait for it: each game's rating change counts as soon as its result is final\./)).toBeInTheDocument();
    click("Close the meetup");
    expect(made.functions.closeNight).not.toHaveBeenCalled();
    // The sheet says what closing writes, and its own "Close the night" goes ahead.
    expect(closeSheet()).toHaveTextContent("Closing writes the final table and the season points.");
    expect(within(closeSheet()).getAllByRole("button").map((button) => button.textContent)).toEqual(["Close the meetup", "Not now"]);
    click("Close the meetup", closeSheet());
    await waitFor(() => expect(made.functions.closeNight).toHaveBeenCalledWith("e2"));
  });

  it("says Closing in the sheet until the server answers, and can't be left meanwhile", async () => {
    let answer = () => undefined as void;
    const made = settled();
    made.functions.closeNight.mockImplementation(
      () => new Promise((resolve) => (answer = () => resolve({ eventId: "e2", closed: true, rounds: 1, results: [] }))),
    );
    await show(made);
    click("Close the meetup");
    click("Close the meetup", closeSheet());
    expect(await within(closeSheet()).findByRole("button", { name: "Closing" })).toBeDisabled();
    expect(within(closeSheet()).getByRole("button", { name: "Not now" })).toBeDisabled();
    answer();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("names the sheet by the question, and gives the keyboard back to Close the night on Not now or Escape", async () => {
    const made = await show(settled());
    const opener = within(screen.getByRole("region", { name: "Close the meetup" })).getByRole("button", { name: "Close the meetup" });
    opener.focus();
    fireEvent.click(opener);
    expect(closeSheet()).toHaveAccessibleName(
      "Close Swiss night 2 after round 1 of 5? Rounds 2, 3, 4 and 5 haven't been played, and won't be. A closed meetup can't be reopened in the app.",
    );
    click("Not now", closeSheet());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(opener).toHaveFocus();
    fireEvent.click(opener);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(opener).toHaveFocus();
    expect(made.functions.closeNight).not.toHaveBeenCalled();
  });

  it("says in the sheet what holds the night, and won't close it, when a game comes unsettled while it is up", async () => {
    const made = settled();
    await show(made);
    click("Close the meetup");
    // Another phone sends a result back while the sheet is up; the page looks again.
    made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [busyRound] });
    fireEvent.click(screen.getByRole("button", { name: "Look again", hidden: true }));
    expect(await within(closeSheet()).findByText("Round 1: board 3 has no result yet.")).toBeInTheDocument();
    expect(within(closeSheet()).getByRole("button", { name: "Close the meetup" })).toBeDisabled();
    click("Not now", closeSheet());
    expect(made.functions.closeNight).not.toHaveBeenCalled();
  });

  it("says, before closing early, which rounds won't be played and that there is no way back", async () => {
    const made = await show(settled());
    click("Close the meetup");
    // Round 1 of the night's five is the only one paired.
    expect(
      within(closeSheet()).getByText(
        "Close Swiss night 2 after round 1 of 5? Rounds 2, 3, 4 and 5 haven't been played, and won't be. A closed meetup can't be reopened in the app.",
      ),
    ).toBeInTheDocument();
    click("Not now");
    expect(made.functions.closeNight).not.toHaveBeenCalled();
  });

  /** The night with so many rounds paired. */
  const afterRounds = (count: number) => {
    const made = during();
    const rounds: Round[] = Array.from({ length: count }, (_, index) => ({ ...settledRound, number: index + 1 }));
    made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds });
    return made;
  };

  it("names the one round that won't be played", async () => {
    await show(afterRounds(4));
    click("Close the meetup");
    expect(
      screen.getByText("Close Swiss night 2 after round 4 of 5? Round 5 hasn't been played, and won't be. A closed meetup can't be reopened in the app."),
    ).toBeInTheDocument();
  });

  it("says every round has been played when closing at the end, and still that there is no way back", async () => {
    await show(afterRounds(5));
    click("Close the meetup");
    expect(screen.getByText("Close Swiss night 2? All 5 rounds have been played. A closed meetup can't be reopened in the app.")).toBeInTheDocument();
    // Every result is final, so there is nothing more to say.
    expect(screen.queryByText(/still waiting on the other player/)).toBeNull();
  });

  describe("results nobody has answered yet", () => {
    const afterRoundsOf = (count: number): Round[] => Array.from({ length: count }, (_, index) => ({ ...settledRound, number: index + 1 }));
    /** The last round with boards 2 and 4 reported, and not answered yet. */
    const reportedOn = (...boards: number[]) => {
      const made = during();
      const last: Round = {
        number: 5,
        boards: settledRound.boards.map((b) => (boards.includes(b.board) ? { ...b, status: "submitted" as const, reportedBy: b.white.userId } : b)),
      };
      made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [...afterRoundsOf(4), last] });
      return made;
    };

    it("don't hold up closing, and the question says what closing does to them", async () => {
      const made = await show(reportedOn(2, 4));
      const close = within(screen.getByRole("region", { name: "Close the meetup" }));
      expect(close.getByRole("button", { name: "Close the meetup" })).toBeEnabled();
      click("Close the meetup");
      expect(screen.getByText("Close Swiss night 2? All 5 rounds have been played. A closed meetup can't be reopened in the app.")).toBeInTheDocument();
      expect(
        screen.getByText(
          "2 results are still waiting on the other player (round 5, boards 2 and 4). Closing makes them final as reported, and nobody can dispute them after that.",
        ),
      ).toBeInTheDocument();
      // In the sheet, as a paragraph of its own before what closing writes.
      const sheet = screen.getByRole("alertdialog");
      expect([...sheet.querySelectorAll("p")].map((line) => line.textContent)).toEqual([
        "2 results are still waiting on the other player (round 5, boards 2 and 4). Closing makes them final as reported, and nobody can dispute them after that.",
        "Closing writes the final table and the season points.",
      ]);
      // The organizer can still close: waiting is a choice, not a rule.
      click("Close the meetup", sheet);
      await waitFor(() => expect(made.functions.closeNight).toHaveBeenCalledWith("e2"));
    });

    it("names the one, and lets the organizer go back to wait or ask", async () => {
      const made = await show(reportedOn(3));
      click("Close the meetup");
      expect(
        screen.getByText(
          "1 result is still waiting on the other player (round 5, board 3). Closing makes it final as reported, and nobody can dispute it after that.",
        ),
      ).toBeInTheDocument();
      click("Not now", screen.getByRole("alertdialog"));
      expect(made.functions.closeNight).not.toHaveBeenCalled();
    });
  });

  it("says round by round what keeps the night from closing, when the server knows more than this screen", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    // This screen shows every game settled; meanwhile results were sent back on another phone.
    const made = settled();
    made.functions.closeNight.mockRejectedValue(
      new FunctionError("cannot-close", "Every game has to be settled before the meetup closes.", {
        blockers: [
          { kind: "unreported", round: 1, boards: [3] },
          { kind: "disputed", round: 1, boards: [1, 2] },
          { kind: "no-show-claim", round: 1, boards: [2] },
        ],
      }),
    );
    await show(made);
    click("Close the meetup");
    click("Close the meetup", closeSheet());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Every game has to be settled before the meetup closes.");
    expect(alert).toHaveTextContent("Round 1: board 3 has no result yet.");
    expect(alert).toHaveTextContent("Round 1: boards 1 and 2 are disputed.");
    expect(alert).toHaveTextContent("Round 1: board 2 has a no-show claim to settle.");
  });

  it("still shows who is here and the results when the pairing server doesn't answer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = during();
    made.functions.nightStatus.mockRejectedValueOnce(new FunctionError("unreachable", "Could not reach the server."));
    await show(made);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "We couldn't ask the server whether the next round can be paired. Check-in and results still work. Pairing and closing need the server.",
    );
    // Everything that comes from the database is still there to work with.
    expect(screen.getByRole("region", { name: "Results, round 1" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /^Here · / })).toBeInTheDocument();
    click("Ask again");
    await waitFor(() => expect(made.functions.nightStatus).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText(/We couldn't ask the server/)).toBeNull());
  });

  it("passes on what the pairing server said when it refused", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = during();
    // A refusal for being no organizer is said in the app's own words, below.
    made.functions.nightStatus.mockRejectedValue(new FunctionError("bad-request", "That isn't a meetup's id."));
    await show(made);
    expect(screen.getByRole("alert")).toHaveTextContent("It said: That isn't a meetup's id.");
  });

  it("says a failed write plainly when the server can't be reached", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = during();
    made.organize.setResult.mockRejectedValue(new Error("offline"));
    await show(made);
    fireEvent.click(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That didn't go through. Check your connection and try again.");
  });
});

describe("the page's sections, by where the night is", () => {
  /** The page's sections from the top down, by their headings, without the counts. */
  const sections = () =>
    [...document.querySelectorAll(".organize-night > section > h2:first-child, .organize-night > details > summary")].map((heading) =>
      heading.textContent?.replace(/ · \d+$/, ""),
    );
  const paired = (rounds: Round[], nightStatus: Partial<NightStatus> = {}) =>
    fakes({ details: { ...duringRound1, rounds }, nightStatus: status({ canPair: false, roundsPaired: rounds.length, nextRound: rounds.length + 1, ...nightStatus }) });
  /** The sections folded into the row at the foot, in order. */
  const folded = () =>
    [...document.querySelectorAll(".organize-more > section > h2:first-child, .organize-more > details > summary")].map((heading) =>
      heading.textContent?.replace(/ · \d+$/, ""),
    );
  const settledRounds = (count: number): Round[] => Array.from({ length: count }, (_, index) => ({ ...settledRound, number: index + 1 }));

  it("has check-in first before round 1, then pairing", async () => {
    await show();
    expect(sections()).toEqual(["Here", "Rounds"]);
  });

  describe("the way to Pair round 1 from the top of the page", () => {
    /** The line above the check-in list, if it is there. */
    const ready = () => document.querySelector(".organize-night > .pair-ready");

    it("says how many are in once round 1 can be paired, above the check-in list, which still leads", async () => {
      await show(fakes({ nightStatus: status({ checkedIn: 9 }) }));
      expect(ready()).toHaveTextContent("9 checked in. Round 1 can be paired. Go to pairing");
      // Above the sections, of which check-in is still the first (rule 1).
      expect(ready()!.compareDocumentPosition(screen.getByRole("region", { name: /^Here · / })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(sections()).toEqual(["Here", "Rounds"]);
    });

    it("goes to Pair round 1 and puts the keyboard on it, in the middle of the screen", async () => {
      const scrolledInto = vi.fn<(options?: boolean | ScrollIntoViewOptions) => void>();
      Element.prototype.scrollIntoView = scrolledInto;
      try {
        const made = await show(fakes({ nightStatus: status({ checkedIn: 9 }) }));
        const link = screen.getByRole("link", { name: "Go to pairing" });
        expect(link).toHaveAttribute("href", "#pair-next");
        fireEvent.click(link);
        const pair = screen.getByRole("button", { name: "Pair round 1" });
        expect(pair).toHaveFocus();
        expect(scrolledInto.mock.contexts).toEqual([pair]);
        expect(scrolledInto).toHaveBeenCalledWith({ block: "center" });
        // Going there pairs nothing.
        expect(made.functions.pairRound).not.toHaveBeenCalled();
      } finally {
        Reflect.deleteProperty(Element.prototype, "scrollIntoView");
      }
    });

    it("is not there while round 1 can't be paired, once it is, or when the pairing server doesn't answer", async () => {
      await show(fakes({ nightStatus: status({ canPair: false, checkedIn: 1, blockers: [{ kind: "too-few-players", checkedIn: 1 }] }) }));
      expect(ready()).toBeNull();
      cleanup();
      await show(paired([busyRound]));
      expect(ready()).toBeNull();
      cleanup();
      await show(paired(settledRounds(1), { canPair: true }));
      expect(ready()).toBeNull();
      cleanup();
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const made = fakes();
      made.functions.nightStatus.mockRejectedValue(new FunctionError("unreachable", "Could not reach the server."));
      await show(made);
      expect(ready()).toBeNull();
      vi.restoreAllMocks();
    });
  });

  it("has the results first while a round is in play, then pairing, check-in, standings and closing", async () => {
    await show(paired([busyRound]));
    expect(sections()).toEqual(["Results, round 1", "Rounds", "More for today"]);
    expect(folded()).toEqual(["Here", "Standings so far", "Close the meetup"]);
  });

  it("starts with the row at the foot shut", async () => {
    await show(paired([busyRound]));
    expect(screen.getByText("More for today", { selector: "summary" }).closest("details")).not.toHaveAttribute("open");
  });

  it("has pairing first once the round is settled and another is to come", async () => {
    await show(paired(settledRounds(2), { canPair: true }));
    expect(sections()).toEqual(["Rounds", "Results, round 2", "Earlier rounds, to correct", "More for today"]);
    expect(folded()).toEqual(["Here", "Standings so far", "Close the meetup"]);
    expect(screen.getByRole("button", { name: "Pair round 3" })).toBeInTheDocument();
  });

  it("has closing first once the last round is settled, then results, standings and check-in", async () => {
    await show(paired(settledRounds(5), { blockers: [{ kind: "all-rounds-paired", rounds: 5 }], nextRound: null }));
    expect(sections()).toEqual(["Close the meetup", "Results, round 5", "Earlier rounds, to correct", "More for today"]);
    expect(folded()).toEqual(["Standings so far", "Here", "Rounds"]);
    expect(within(screen.getByRole("region", { name: "Close the meetup" })).getByRole("button", { name: "Close the meetup" })).toBeEnabled();
  });

  it("keeps the order, with check-in and results, when the pairing server doesn't answer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = paired([busyRound]);
    made.functions.nightStatus.mockRejectedValue(new FunctionError("unreachable", "Could not reach the server."));
    await show(made);
    expect(sections()).toEqual(["Results, round 1", "Rounds", "More for today"]);
    expect(folded()).toEqual(["Here", "Standings so far", "Close the meetup"]);
    expect(screen.getByRole("region", { name: "Results, round 1" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /^Here · / })).toBeInTheDocument();
  });

  it("shows Close the night disabled until every game is settled, with what holds it up listed under it", async () => {
    await show(paired([busyRound]));
    const close = within(screen.getByRole("region", { name: "Close the meetup" }));
    expect(close.getByRole("button", { name: "Close the meetup" })).toBeDisabled();
    expect(within(close.getByRole("list", { name: "Before the meetup can close" })).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Round 1: board 3 has no result yet.",
      "Round 1: board 1 is disputed.",
      "Round 1: board 2 has a no-show claim to settle.",
    ]);
  });

  it("lists nothing under Close the night once every game is settled", async () => {
    await show(paired(settledRounds(1), { canPair: true }));
    const close = within(screen.getByRole("region", { name: "Close the meetup" }));
    expect(close.getByRole("button", { name: "Close the meetup" })).toBeEnabled();
    expect(close.queryByRole("list")).toBeNull();
  });

  it("takes no tap for a moment after the sections change places, then takes them again", async () => {
    // Round 1 is paired by this tap: the results move to the top, under wherever the finger is.
    const made = fakes();
    made.functions.pairRound.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [busyRound] });
      return Promise.resolve({ eventId: "e2", created: true, round: { id: "r1", number: 1, boards: [] } });
    });
    await show(made);
    click("Pair round 1");
    await waitFor(() => expect(sections()[0]).toBe("Results, round 1"));
    await waitFor(() => expect(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" })).toBeEnabled());
    fireEvent.click(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
    expect(made.organize.setResult).not.toHaveBeenCalled();
    clock = new Date(NOW.getTime() + 2_000);
    fireEvent.click(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
    await waitFor(() => expect(made.organize.setResult).toHaveBeenCalledWith("g3", "1-0", { status: "pending", result: null }));
  });

  describe("where the page is when they do", () => {
    /** Round 1 with every game settled but board 3, Walk-in Wes v Ana Silva, which has no result yet. */
    const oneLeft: Round = {
      ...settledRound,
      boards: settledRound.boards.map((b) => (b.board === 3 ? { ...b, status: "pending" as const, result: null } : b)),
    };
    const playing = () => paired([oneLeft]);
    /** How far down the page is, and every time something sets it. */
    let scrolledTo = vi.fn<(top: number) => void>();
    let scrolledInto = vi.fn<(options?: boolean | ScrollIntoViewOptions) => void>();
    const page = () => document.scrollingElement ?? document.documentElement;
    beforeEach(() => {
      scrolledTo = vi.fn<(top: number) => void>();
      Object.defineProperty(page(), "scrollTop", { configurable: true, get: () => 1_800, set: scrolledTo });
      // The test browser lays nothing out and has no scrollIntoView.
      scrolledInto = vi.fn<(options?: boolean | ScrollIntoViewOptions) => void>();
      Element.prototype.scrollIntoView = scrolledInto;
    });
    /** Waits for the sections to change places, and for what the page does about it after it is drawn. */
    const movedPlaces = async () => {
      await waitFor(() => expect(sections()[0]).toBe("Rounds"));
      await act(() => Promise.resolve());
    };
    afterEach(() => {
      Reflect.deleteProperty(page(), "scrollTop");
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
      vi.restoreAllMocks();
    });

    it("goes back to the top, where the next thing to do is, when nothing is in hand", async () => {
      const made = playing();
      await show(made);
      made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [settledRound] });
      // A phone reports board 3, and the twenty seconds are up.
      document.dispatchEvent(new Event("visibilitychange"));
      await movedPlaces();
      expect(scrolledTo).toHaveBeenCalledWith(0);
    });

    it("keeps the line with Undo for the round's last result on the screen, and Undo works", async () => {
      const made = playing();
      made.organize.setResult.mockImplementationOnce(() => {
        made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [settledRound] });
        return Promise.resolve();
      });
      made.organize.reopenGame.mockImplementationOnce(() => {
        made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [oneLeft] });
        return Promise.resolve();
      });
      // Once the sections have moved, the line is below the foot of the screen.
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
        return this.classList.contains("just-done") ? new DOMRect(0, 2_400, 390, 48) : new DOMRect(0, 0, 0, 0);
      });
      await show(made);
      fireEvent.click(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
      await movedPlaces();
      const line = within(row(3)).getByRole("status").parentElement!;
      expect(line).toHaveTextContent("Board 3 set to 1-0.");
      // Not the top of the page, where the line would be out of reach: the line, brought into view.
      expect(scrolledTo).not.toHaveBeenCalled();
      expect(scrolledInto).toHaveBeenCalledTimes(1);
      expect(scrolledInto.mock.contexts[0]).toBe(line);
      expect(scrolledInto).toHaveBeenCalledWith({ block: "center" });
      clock = new Date(NOW.getTime() + 3_000);
      await waitFor(() => expect(within(row(3)).getByRole("button", { name: "Undo" })).toBeEnabled(), { timeout: 3_000 });
      click("Undo", row(3));
      await waitFor(() => expect(made.organize.reopenGame).toHaveBeenCalledWith("g3", { status: "final", result: "1-0" }));
      await waitFor(() => expect(row(3)).toHaveTextContent("No result yet."));
    });

    it("keeps Undo on the screen when it is tapped while the page is still settling, so a second tap takes the result back", async () => {
      const made = playing();
      // The look again after the round's last result takes a second, so the sections move, and the
      // page settles, a second after the write: Undo can be tapped before the page takes taps again.
      made.organize.setResult.mockImplementationOnce(() => {
        made.events.loadNight.mockImplementation(() => {
          clock = new Date(NOW.getTime() + 1_000);
          return Promise.resolve({ ...duringRound1, rounds: [settledRound] });
        });
        return Promise.resolve();
      });
      await show(made);
      fireEvent.click(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
      await movedPlaces();
      clock = new Date(NOW.getTime() + 2_100);
      await waitFor(() => expect(within(row(3)).getByRole("button", { name: "Undo" })).toBeEnabled(), { timeout: 3_000 });
      click("Undo", row(3));
      expect(made.organize.reopenGame).not.toHaveBeenCalled();
      expect(within(row(3)).getByRole("button", { name: "Undo" })).toBeInTheDocument();
      clock = new Date(NOW.getTime() + 3_000);
      click("Undo", row(3));
      await waitFor(() => expect(made.organize.reopenGame).toHaveBeenCalledWith("g3", { status: "final", result: "1-0" }));
    });

    it("keeps the latest tap's line in view, not an earlier one's still up beside it", async () => {
      // Boards 3 and 4 have no result. The organizer sets board 4, then board 3, the round's last.
      const withBoard4 = (status: Board["status"], result: Board["result"]): Round => ({
        ...oneLeft,
        boards: oneLeft.boards.map((b) => (b.board === 4 ? { ...b, status, result } : b)),
      });
      const allSet: Round = { ...settledRound, boards: settledRound.boards.map((b) => (b.board === 4 ? { ...b, result: "1-0" as const } : b)) };
      const made = fakes({ details: { ...duringRound1, rounds: [withBoard4("pending", null)] }, nightStatus: status({ canPair: false, roundsPaired: 1, nextRound: 2 }) });
      made.organize.setResult
        .mockImplementationOnce(() => {
          made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [withBoard4("final", "1-0")] });
          return Promise.resolve();
        })
        .mockImplementationOnce(() => {
          made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [allSet] });
          return Promise.resolve();
        });
      // Once the sections have moved, board 4's line is on the screen and board 3's below its foot.
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
        if (!this.classList.contains("just-done")) return new DOMRect(0, 0, 0, 0);
        return this.textContent?.startsWith("Board 3") ? new DOMRect(0, 2_400, 390, 48) : new DOMRect(0, 300, 390, 48);
      });
      await show(made);
      fireEvent.click(within(row(4)).getByRole("button", { name: "Sam won 1-0" }));
      await waitFor(() => expect(within(row(4)).getByRole("status")).toHaveTextContent("Board 4 set to 1-0."));
      clock = new Date(NOW.getTime() + 1_000);
      await waitFor(() => expect(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" })).toBeEnabled());
      fireEvent.click(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
      await movedPlaces();
      // Never sent to the top. Board 4's line has the keyboard now, and React, putting it back
      // on that line as the sections move, puts the page back where it is: 1,800, no move at all.
      expect(scrolledTo.mock.calls.filter(([top]) => top !== 1_800)).toEqual([]);
      expect(scrolledInto.mock.contexts).toEqual([within(row(3)).getByRole("status").parentElement]);
    });

    it("still goes back to the top long after a tap put the keyboard on a heading and left it there", async () => {
      // Round 1 is paired by a tap, which puts the keyboard on its results; nothing else is tapped.
      const made = fakes();
      made.functions.pairRound.mockImplementationOnce(() => {
        made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [oneLeft] });
        made.functions.nightStatus.mockResolvedValue(status({ canPair: false, roundsPaired: 1, nextRound: 2 }));
        return Promise.resolve({ eventId: "e2", created: true, round: { id: "r1", number: 1, boards: [] } });
      });
      await show(made);
      click("Pair round 1");
      await waitFor(() => expect(screen.getByRole("heading", { name: "Results, round 1" })).toHaveFocus());
      scrolledTo.mockClear();
      // A minute on, the last result comes in from a phone: Pair round 2 leads, and the page goes to it.
      clock = new Date(NOW.getTime() + 60_000);
      made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [settledRound] });
      made.functions.nightStatus.mockResolvedValue(status({ canPair: true, roundsPaired: 1, nextRound: 2 }));
      document.dispatchEvent(new Event("visibilitychange"));
      await movedPlaces();
      expect(scrolledTo).toHaveBeenCalledWith(0);
      expect(scrolledInto).not.toHaveBeenCalled();
    });

    it("leaves the page where it is while the organizer types, when a look again changes the phase", async () => {
      const made = playing();
      await show(made);
      const field = screen.getByLabelText("Check in someone else");
      field.focus();
      fireEvent.change(field, { target: { value: "Zo" } });
      made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [settledRound] });
      document.dispatchEvent(new Event("visibilitychange"));
      await movedPlaces();
      expect(scrolledTo).not.toHaveBeenCalled();
      expect(scrolledInto).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(field);
      expect(field).toHaveValue("Zo");
    });

    it("brings the field being typed in back on the screen if the sections moved it off", async () => {
      const made = playing();
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
        return this.id === "organize-find" ? new DOMRect(0, -600, 300, 48) : new DOMRect(0, 0, 0, 0);
      });
      await show(made);
      const field = screen.getByLabelText("Check in someone else");
      field.focus();
      made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [settledRound] });
      document.dispatchEvent(new Event("visibilitychange"));
      await movedPlaces();
      expect(scrolledTo).not.toHaveBeenCalled();
      expect(scrolledInto.mock.contexts).toEqual([field]);
    });
  });
});

describe("what a tap came to", () => {
  const during = () => fakes({ details: duringRound1, nightStatus: status({ canPair: false, roundsPaired: 1, nextRound: 2, checkedIn: 9, blockers: [] }) });
  /** The phone wakes, or the twenty seconds are up: the screen looks at the night again. */
  const lookAgain = () => document.dispatchEvent(new Event("visibilitychange"));
  /** So many seconds on, the screen looks again and shows what it fetched: the night, renamed to tell. */
  async function looksAgainAfter(made: ReturnType<typeof fakes>, seconds: number) {
    clock = new Date(NOW.getTime() + seconds * 1000);
    const name = `Swiss night 2, ${seconds} seconds on`;
    made.organize.loadNight.mockResolvedValue({ ...night("open"), name });
    lookAgain();
    await screen.findByRole("heading", { name });
  }

  it("is said in the strip that stays at the bottom of the screen, with which game it was about", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = during();
    made.organize.setResult.mockRejectedValue(new StaleError());
    await show(made);
    fireEvent.click(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
    const alert = await screen.findByRole("alert");
    // Not under the night's title, a long scroll from the row: in the strip fixed over the page.
    expect(alert.parentElement).toHaveClass("night-said");
    expect(alert).toHaveTextContent("Round 1, board 3That changed on another phone before this got there, so nothing was written.");
  });

  it("says whose check-in didn't go through", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = fakes();
    made.events.checkIn.mockRejectedValue(new Error("offline"));
    await show(made);
    click("Check in");
    const alert = await screen.findByRole("alert");
    expect(alert.parentElement).toHaveClass("night-said");
    expect(alert).toHaveTextContent("Marcus BellThat didn't go through. Check your connection and try again.");
  });

  it("stays through later looks when it was a refusal, until OK or the next tap", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = during();
    made.organize.setResult.mockRejectedValueOnce(new StaleError());
    await show(made);
    fireEvent.click(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
    await screen.findByRole("alert");
    await looksAgainAfter(made, 21);
    expect(screen.getByRole("alert")).toHaveTextContent("That changed on another phone");
    click("OK");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("goes when the next tap is made", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = during();
    made.organize.setResult.mockRejectedValueOnce(new StaleError());
    await show(made);
    fireEvent.click(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
    await screen.findByRole("alert");
    await waitFor(() => expect(within(row(3)).getByRole("button", { name: "Draw ½-½" })).toBeEnabled());
    fireEvent.click(within(row(3)).getByRole("button", { name: "Draw ½-½" }));
    await waitFor(() => expect(made.organize.setResult).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("takes \"check your connection\" away once the connection is back, and not before", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = during();
    await show(made);
    // Offline: the write fails, and so does the look at the night after it.
    made.organize.setResult.mockRejectedValue(new Error("offline"));
    made.organize.loadNight.mockRejectedValue(new Error("offline"));
    fireEvent.click(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(2));
    const said = () => screen.getAllByRole("alert").map((alert) => alert.textContent);
    expect(said()).toEqual([
      "We couldn't fetch the meetup again, so this may be out of date. Check your connection.",
      "Round 1, board 3That didn't go through. Check your connection and try again.",
    ]);
    // Still offline at the next look, twenty seconds on: both stay.
    clock = new Date(NOW.getTime() + 20_000);
    const looks = made.organize.loadNight.mock.calls.length;
    lookAgain();
    await waitFor(() => expect(made.organize.loadNight.mock.calls.length).toBeGreaterThan(looks));
    expect(said()).toHaveLength(2);
    // Back: the next look succeeds, the screen shows the night as it is, and both go.
    await looksAgainAfter(made, 40);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(row(3)).toHaveTextContent("No result yet.");
  });

  it("keeps it long enough to be read when the connection comes straight back", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = during();
    // One request is lost; the look at the night after it gets through.
    made.organize.setResult.mockRejectedValueOnce(new Error("offline"));
    await show(made);
    fireEvent.click(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
    await screen.findByRole("alert");
    // A look a second later doesn't take it away: nobody would have read it.
    await looksAgainAfter(made, 1);
    expect(screen.getByRole("alert")).toHaveTextContent("That didn't go through. Check your connection and try again.");
    // The next one does.
    await looksAgainAfter(made, 21);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps what the database refused until OK or the next tap, connection or no", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = during();
    // As supabase-js throws it: the database answered, with its code.
    made.organize.setResult.mockRejectedValueOnce({ message: "permission denied for table games", code: "42501" });
    await show(made);
    fireEvent.click(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
    await screen.findByRole("alert");
    await looksAgainAfter(made, 21);
    expect(screen.getByRole("alert")).toHaveTextContent("That didn't go through.");
  });

  it("says a member couldn't be looked up, rather than that nobody has that name", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = fakes();
    made.organize.findMembers.mockRejectedValue(new Error("offline"));
    await show(made);
    fireEvent.change(screen.getByLabelText("Check in someone else"), { target: { value: "wes" } });
    click("Find");
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't look that up. Check your connection and try again.");
    expect(screen.queryByText("Nobody by that name has an account.")).toBeNull();
  });
});

describe("other nights", () => {
  const closedNight = (): Tonight => ({
    ...duringRound1,
    night: night("closed"),
    rounds: [{ number: 1, boards: busyRound.boards.map((b) => ({ ...b, status: "final" as const, result: b.result ?? "1-0", noShowClaim: null, disputedAs: null })) }],
    final: [],
  });

  it("links a closed night to its final table, with its results to correct", async () => {
    await show(fakes({ nights: [night("closed")], details: closedNight() }));
    // One round of the five planned was played before it closed.
    expect(screen.getByText(/^Closed after 1 of 5 rounds\. The final table and the season points are written\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See the final table" })).toHaveAttribute("href", "/nights/e2");
    expect(screen.getByText("Correct a result")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel the meetup" })).toBeNull();
  });

  it("gives a closed night's line a paper edge, as nothing on it is live (rule 2)", async () => {
    await show(fakes({ nights: [night("closed")], details: closedNight() }));
    expect(screen.getByText(/^Closed after 1 of 5 rounds\./)).toHaveClass("notice", "notice-over");
    cleanup();
    // An open night is live: its line keeps the red edge.
    await show(fakes({ details: duringRound1 }));
    expect(screen.getByText("Open. Players see it on the Meetup screen.")).toHaveClass("notice");
    expect(screen.getByText("Open. Players see it on the Meetup screen.")).not.toHaveClass("notice-over");
  });

  it("gives a cancelled night's line the same paper edge, and leaves a draft's red, as it waits on the organizer (rule 2)", async () => {
    await show(fakes({ nights: [night("cancelled")], details: null }));
    expect(screen.getByText("Cancelled. Players see that it's off.")).toHaveClass("notice", "notice-over");
    cleanup();
    await show(fakes({ nights: [night("draft")], details: null }));
    expect(screen.getByText("A draft. Players can't see it until you open it.")).toHaveClass("notice");
    expect(screen.getByText("A draft. Players can't see it until you open it.")).not.toHaveClass("notice-over");
  });

  it("leaves out how many spaces are taken once a night with a limit is closed", async () => {
    const spaces = { limit: 8, taken: 8, releasesAt: "2026-11-21T00:00:00Z", released: true, waiting: [dee] };
    await show(fakes({ details: { ...duringRound1, spaces } }));
    expect(screen.getByText("8 of 8 spaces taken · 1 waiting")).toHaveClass("spaces-line");
    cleanup();
    await show(fakes({ nights: [night("closed")], details: { ...closedNight(), spaces } }));
    expect(screen.getByText(/^Closed after 1 of 5 rounds\./)).toBeInTheDocument();
    expect(screen.queryByText(/spaces taken/)).toBeNull();
    expect(document.querySelector(".spaces-line")).toBeNull();
  });

  it("corrects a closed night's result, then works its table and the season out again", async () => {
    const made = await show(fakes({ nights: [night("closed")], details: closedNight() }));
    fireEvent.click(screen.getByText("Correct a result"));
    click("Correct it", row(4));
    expect(row(4)).toHaveTextContent("then the meetup's table and the season");
    expect(within(row(4)).queryByRole("button", { name: /^Send back/ })).toBeNull();
    fireEvent.click(within(row(4)).getByRole("button", { name: "Sam won 1-0" }));
    await waitFor(() => expect(made.organize.setResult).toHaveBeenCalledWith("g4", "1-0", { status: "final", result: "0-1" }));
    await waitFor(() => expect(made.functions.recomputeStandings).toHaveBeenCalledWith("e2"));
  });

  /** The closed night's table as close-night wrote it: a point for each winner and for the bye. */
  const tableOf = (points: Record<string, number>): Tonight["final"] =>
    Object.entries(points).map(([userId, gamePoints], index) => ({ userId, place: index + 1, gamePoints, seasonPoints: gamePoints * 10 }));
  const asPlayed = { "u-ellie": 1, "u-marcus": 1, "u-wes": 1, "u-kim": 1, "u-lee": 1, "u-priya": 0, "u-dee": 0, "u-ana": 0, "u-sam": 0 };
  const theTable = () => within(screen.getByRole("region", { name: "The table" }));

  it("says the result is saved when working the table out again fails, and offers that until it has gone through", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = fakes({ nights: [night("closed")], details: { ...closedNight(), final: tableOf(asPlayed) } });
    // The functions are down: the game is written, the table is not worked out again.
    made.functions.recomputeStandings.mockRejectedValue(new FunctionError("unreachable", "Could not reach the server."));
    await show(made);
    expect(theTable().queryByRole("note")).toBeNull();
    fireEvent.click(screen.getByText("Correct a result"));
    click("Correct it", row(4));
    fireEvent.click(within(row(4)).getByRole("button", { name: "Sam won 1-0" }));
    const alert = await screen.findByRole("alert");
    // Not "that didn't go through": half of it did, and the screen says which half.
    expect(alert).toHaveTextContent(
      "Round 1, board 4The result is saved, but the meetup's table and the season haven't been worked out again. They still show the old result.",
    );
    expect(made.organize.setResult).toHaveBeenCalledWith("g4", "1-0", { status: "final", result: "0-1" });
    expect(theTable().getByRole("note", { name: "The table is behind" })).toHaveTextContent("A corrected result is saved");
    // Trying again from the message fails too, and the page goes on offering it.
    const again = within(alert.parentElement!).getByRole("button", { name: "Work the table out again" });
    await waitFor(() => expect(again).toBeEnabled());
    fireEvent.click(again);
    await waitFor(() => expect(made.functions.recomputeStandings).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("alert")).toHaveTextContent("That didn't go through. Check your connection and try again.");
    expect(theTable().getByRole("note", { name: "The table is behind" })).toBeInTheDocument();
    // The functions are back: the button on the page does it, and the notice goes.
    made.functions.recomputeStandings.mockResolvedValue({ eventId: "e2", changed: true, rounds: 1, results: [] });
    await waitFor(() => expect(theTable().getByRole("button", { name: "Work the table out again" })).toBeEnabled());
    fireEvent.click(theTable().getByRole("button", { name: "Work the table out again" }));
    expect(await theTable().findByRole("status")).toHaveTextContent("Done. The table and the season now match the results.");
    expect(theTable().queryByRole("note")).toBeNull();
    expect(made.functions.recomputeStandings).toHaveBeenCalledTimes(3);
  });

  it("says a closed night's table is behind on any phone, from the table not adding up to the games", async () => {
    // Board 4 was corrected to Kim Ito's win on another phone, and the table still has Sam Lee's.
    const stale = tableOf({ ...asPlayed, "u-sam": 1, "u-kim": 0 });
    await show(fakes({ nights: [night("closed")], details: { ...closedNight(), final: stale } }));
    expect(theTable().getByRole("note", { name: "The table is behind" })).toBeInTheDocument();
    expect(theTable().getByRole("button", { name: "Work the table out again" })).toBeEnabled();
  });

  it("always offers to work a closed night's table out again, and says when nothing changed", async () => {
    const made = await show(fakes({ nights: [night("closed")], details: { ...closedNight(), final: tableOf(asPlayed) } }));
    expect(theTable().queryByRole("note")).toBeNull();
    expect(theTable().getByText(/^After a correction the meetup's table and the season are worked out again by themselves\./)).toBeInTheDocument();
    click("Work the table out again");
    await waitFor(() => expect(made.functions.recomputeStandings).toHaveBeenCalledWith("e2"));
    expect(await theTable().findByRole("status")).toHaveTextContent("Done. The table already matched the results, so nothing changed.");
  });

  it("says who settled a closed night's games too, naming the day when it was another day", async () => {
    const made = fakes({ nights: [night("closed")], details: closedNight() });
    made.organize.loadSettled.mockResolvedValue(
      new Map<string, Settled>([["g4", { gameId: "g4", action: { kind: "result", result: "1-0" }, by: "Priya Raman", at: "2026-11-18T01:05:00Z" }]]),
    );
    await show(made);
    fireEvent.click(screen.getByText("Correct a result"));
    expect(row(4)).toHaveTextContent("Set to 1-0 by Priya Raman on Tue, Nov 17 at 8:05 PM.");
  });

  it("reopens a cancelled night", async () => {
    const made = await show(fakes({ nights: [night("cancelled")], details: null }));
    click("Reopen it");
    await waitFor(() => expect(made.organize.setNightStatus).toHaveBeenCalledWith("e2", "open"));
  });

  it("says when there is no such night", async () => {
    await show(fakes({ nights: [] }), "nope");
    expect(screen.getByRole("heading", { name: "No such meetup" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All meetups" })).toHaveAttribute("href", "/organize");
  });

  it("has the way back to every night at the top and the foot of the page", async () => {
    await show(fakes({ nights: [night("open")], details: duringRound1 }));
    const back = screen.getAllByRole("link", { name: "All meetups" });
    expect(back.map((link) => link.getAttribute("href"))).toEqual(["/organize", "/organize"]);
    // The first is above the night's name, small; the second is under everything else on the page.
    expect(back[0]!.compareDocumentPosition(screen.getByRole("heading", { level: 1 })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(back[0]!.closest("p")).toHaveClass("back-link");
    expect(screen.getByRole("region", { name: /^Results, round/ }).compareDocumentPosition(back[1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(back[1]!.closest("p")).toHaveClass("past-link");
    fireEvent.click(back[0]!);
    expect(await screen.findByRole("heading", { name: "All the meetups" })).toBeInTheDocument();
  });
});

// A round robin for a small room. The server says when one is on offer and
// where a night that began as one stands; the page offers it only then, says what it will mean, and
// pairs it only on the organizer's tap.
describe("a round robin for a small room", () => {
  const room = [ellie, priya, marcus, dee, wes, ana];
  const six: Tonight = { ...beforeRound1, attendees: room.map((who) => attendee(who, true)) };
  const five: Tonight = { ...beforeRound1, attendees: room.slice(0, 5).map((who) => attendee(who, true)) };
  const rounds = () => within(screen.getByRole("region", { name: "Rounds" }));
  const offered = (players: number, bye: string | null = null, more: Partial<NightStatus> = {}) =>
    status({ checkedIn: players, roundRobin: { state: "offered", players, rounds: players % 2 === 0 ? players - 1 : players, bye }, ...more });

  it("is offered when the server says the room fits one, under Pair round 1, with what it will mean", async () => {
    await show(fakes({ details: six, nightStatus: offered(6) }));
    expect(rounds().getByRole("heading", { level: 3, name: "Or a round robin" })).toBeInTheDocument();
    expect(rounds().getByText("With 6 here, everyone can play everyone once in 5 rounds, and nobody meets twice.")).toBeInTheDocument();
    expect(
      rounds().getByText("It needs the same players for the whole meetup. If someone arrives late or leaves, the rounds left are paired as a Swiss."),
    ).toBeInTheDocument();
    expect(rounds().getByText("The choice is made when round 1 is paired.")).toBeInTheDocument();
    // The Swiss stays the main button, first; the round robin is the second.
    const buttons = rounds().getAllByRole("button").map((button) => [button.textContent, button.className]);
    expect(buttons).toEqual([
      ["Pair round 1", "button button-primary"],
      ["Pair a round robin", "button"],
    ]);
  });

  it("names who sits out round 1 of the round robin in an odd room, beside who would under Swiss pairing", async () => {
    await show(fakes({ details: five, nightStatus: offered(5, "u-marcus", { nextBye: "u-wes" }) }));
    expect(rounds().getByText("5 checked in. If paired now, Walk-in Wes sits out with the bye.")).toBeInTheDocument();
    expect(
      rounds().getByText("Each round one person sits out with a point, a different one every time. Marcus Bell sits out round 1."),
    ).toBeInTheDocument();
  });

  it("says what becomes of the rounds the night has left over", async () => {
    const four: Tonight = { ...beforeRound1, attendees: room.slice(0, 4).map((who) => attendee(who, true)) };
    await show(fakes({ details: four, nightStatus: offered(4) }));
    expect(rounds().getByText("With 4 here, everyone can play everyone once in 3 rounds, and nobody meets twice.")).toBeInTheDocument();
    expect(
      rounds().getByText("Rounds 4 and 5 are then paired as a Swiss, so they are rematches. Or close the meetup after round 3."),
    ).toBeInTheDocument();
  });

  it("is not offered when the server does not offer it", async () => {
    // Too many for the night's rounds, a server from before the round robin, and a night that cannot be paired.
    for (const nightStatus of [
      status({ checkedIn: 9, roundRobin: null }),
      status({ checkedIn: 6 }),
      offered(6, null, { canPair: false, blockers: [{ kind: "not-open", status: "closed" }] }),
    ]) {
      await show(fakes({ details: six, nightStatus }));
      expect(screen.queryByRole("button", { name: "Pair a round robin" })).toBeNull();
      expect(screen.queryByRole("heading", { name: "Or a round robin" })).toBeNull();
      cleanup();
    }
  });

  it("pairs a round robin only when the organizer taps it, and says so to the server", async () => {
    const made = await show(fakes({ details: six, nightStatus: offered(6) }));
    expect(made.functions.pairRound).not.toHaveBeenCalled();
    fireEvent.click(rounds().getByRole("button", { name: "Pair a round robin" }));
    await waitFor(() => expect(made.functions.pairRound).toHaveBeenCalledWith("e2", 1, { roundRobin: true }));
    expect(made.functions.pairRound).toHaveBeenCalledTimes(1);
    // The page looks again, as after any pairing.
    await waitFor(() => expect(made.functions.nightStatus).toHaveBeenCalledTimes(2));
  });

  it("pairs a Swiss round, with no word about a round robin, when Pair round 1 is tapped instead", async () => {
    const made = await show(fakes({ details: six, nightStatus: offered(6) }));
    fireEvent.click(rounds().getByRole("button", { name: "Pair round 1" }));
    await waitFor(() => expect(made.functions.pairRound).toHaveBeenCalledWith("e2", 1));
    expect(made.functions.pairRound.mock.calls).toEqual([["e2", 1]]);
  });

  it("shows what the server said when the room stopped fitting before the tap got there", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = fakes({ details: six, nightStatus: offered(6) });
    const said =
      "Round 1 cannot be paired: a round robin needs three or more players, and few enough that everyone can play everyone within the meetup's rounds.";
    made.functions.pairRound.mockRejectedValue(new FunctionError("cannot-pair", said, { blockers: [], nextRound: 1 }));
    await show(made);
    fireEvent.click(rounds().getByRole("button", { name: "Pair a round robin" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(said);
    vi.restoreAllMocks();
  });

  // Once round 1 is paired the offer is gone, and the page says where the night stands.
  const underWay: Tonight = { ...duringRound1, rounds: [settledRound] };
  const robinNight = (roundRobin: RoundRobinStatus | null, more: Partial<NightStatus> = {}) =>
    fakes({ details: underWay, nightStatus: status({ checkedIn: 9, roundsPaired: 1, nextRound: 2, roundRobin, ...more }) });

  it("says which round of the schedule is next, and offers nothing more to choose", async () => {
    await show(robinNight({ state: "scheduled", players: 9, round: 2, rounds: 9 }));
    expect(rounds().getByText("A round robin: everyone plays everyone once. Round 2 of 9 is next.")).toBeInTheDocument();
    expect(rounds().getByRole("button", { name: "Pair round 2" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pair a round robin" })).toBeNull();
    expect(screen.queryByRole("note", { name: "The round robin" })).toBeNull();
  });

  it("warns, before the tap, that someone who left or arrived ends the round robin, and names them", async () => {
    await show(robinNight({ state: "ended", reason: "room-changed", arrived: [], left: ["u-dee"] }));
    expect(rounds().getByRole("note", { name: "The round robin" })).toHaveTextContent(
      "Dee Okafor has left. Paired now, round 2 is a Swiss round, and so is the rest of the meetup. If that's a mistake, put them back in first.",
    );
    expect(rounds().getByRole("button", { name: "Pair round 2" })).toBeInTheDocument();
    cleanup();
    await show(robinNight({ state: "ended", reason: "room-changed", arrived: ["u-nobody"], left: [] }));
    expect(rounds().getByRole("note", { name: "The round robin" })).toHaveTextContent(
      "one player has arrived. Paired now, round 2 is a Swiss round, and so is the rest of the meetup.",
    );
  });

  it("says when everyone has played everyone, and when the night has gone back to Swiss pairing", async () => {
    await show(robinNight({ state: "ended", reason: "complete", rounds: 1 }));
    expect(rounds().getByText("Everyone has played everyone once. Round 2 is paired as a Swiss, so expect rematches.")).toBeInTheDocument();
    cleanup();
    await show(robinNight({ state: "ended", reason: "paired-as-swiss", since: 2 }, { roundsPaired: 2, nextRound: 3 }));
    expect(rounds().getByText("This meetup began as a round robin. Since round 2 it is paired as a Swiss.")).toBeInTheDocument();
  });

  it("says nothing about a round robin on a Swiss night", async () => {
    await show(robinNight(null));
    expect(screen.queryByText(/round robin/i)).toBeNull();
  });
});

describe("how fresh the page is", () => {
  const updated = () => screen.getByText(/^Updated /).textContent;
  const lookButton = () => screen.getByRole<HTMLButtonElement>("button", { name: /^(Look again|Looking)$/ });
  const inPlay = () => fakes({ nights: [night("open")], details: duringRound1 });

  it("says when it last looked, and looks again on a tap", async () => {
    const made = await show(inPlay());
    expect(updated()).toBe("Updated just now");
    const looks = made.organize.loadNight.mock.calls.length;
    fireEvent.click(lookButton());
    await waitFor(() => expect(made.organize.loadNight.mock.calls.length).toBeGreaterThan(looks));
    await waitFor(() => expect(lookButton()).toBeEnabled());
    expect(updated()).toBe("Updated just now");
  });

  it("gives the age as it is after a look fails, and leaves the out-of-date sentence to the strip", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = await show(inPlay());
    made.organize.loadNight.mockRejectedValue(new Error("offline"));
    clock = new Date(NOW.getTime() + 20_000);
    fireEvent.click(lookButton());
    await screen.findByRole("alert");
    expect(updated()).toBe("Updated 20 seconds ago");
    // Said once, in the strip that is always in view, and not a second time beside this line.
    expect(
      screen.getAllByText("We couldn't fetch the meetup again, so this may be out of date. Check your connection."),
    ).toHaveLength(1);
    vi.restoreAllMocks();
  });
});

describe("the big screen", () => {
  const bigScreen = () => screen.queryByRole("link", { name: /big screen$/ });

  it("is a link away from an open night, before round 1 and during the night", async () => {
    await show();
    expect(screen.getByRole("link", { name: "Put it on the big screen" })).toHaveAttribute("href", "/nights/e2/big-screen");
  });

  it("is a link away from a closed night, for its final table", async () => {
    await show(fakes({ nights: [night("closed")], details: { ...duringRound1, night: night("closed"), final: [] } }));
    expect(screen.getByRole("link", { name: "Put the final table on the big screen" })).toHaveAttribute("href", "/nights/e2/big-screen");
  });

  it("is not offered for a draft, which players can't see, or a cancelled night", async () => {
    await show(fakes({ nights: [night("draft")] }));
    expect(bigScreen()).toBeNull();
    cleanup();
    await show(fakes({ nights: [night("cancelled")], details: null }));
    expect(bigScreen()).toBeNull();
  });
});

describe("an organizer whose role an admin took away while the page was open", () => {
  const during = () => fakes({ details: duringRound1, nightStatus: status({ canPair: false, roundsPaired: 1, nextRound: 2, checkedIn: 9, blockers: [] }) });

  it("is told that, not that the night changed on another phone, when a tap is refused", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = during();
    const stillOrganizer = vi.fn(() => Promise.resolve(false));
    Object.assign(made.organize, { stillOrganizer });
    // The guarded write changes nothing: the policies no longer let this person write.
    made.organize.setResult.mockRejectedValue(new StaleError());
    await show(made);
    fireEvent.click(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Round 1, board 3You aren't an organizer any more, so nothing was saved. If that's a mistake, ask an admin.");
    expect(alert).not.toHaveTextContent("another phone");
    expect(stillOrganizer).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  it("is told so when the database refuses a check-in by its policies", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = fakes();
    Object.assign(made.organize, { stillOrganizer: vi.fn(() => Promise.resolve(false)) });
    made.events.checkIn.mockRejectedValue(Object.assign(new Error("new row violates row-level security policy"), { code: "42501" }));
    await show(made);
    click("Check in");
    expect(await screen.findByRole("alert")).toHaveTextContent("Marcus BellYou aren't an organizer any more, so nothing was saved.");
    vi.restoreAllMocks();
  });

  it("is told so, not that it worked, when the database keeps a check-in they marked as left", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = during();
    const stillOrganizer = vi.fn(() => Promise.resolve(false));
    Object.assign(made.organize, { stillOrganizer });
    // The delete removed nothing, and the check-in is still there (supabase-events.ts).
    made.events.undoCheckIn.mockRejectedValue(new CheckInKeptError());
    await show(made);
    click("Mark as left: Ellie Park");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Ellie ParkYou aren't an organizer any more, so nothing was saved. If that's a mistake, ask an admin.",
    );
    expect(screen.queryByText("Ellie Park marked as left.")).toBeNull();
    expect(stillOrganizer).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  it("is told so when the database keeps the check-in an Undo takes back", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = fakes();
    Object.assign(made.organize, { stillOrganizer: vi.fn(() => Promise.resolve(false)) });
    made.events.checkIn.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue({ ...beforeRound1, attendees: [ellie, priya, marcus].map((who) => attendee(who, true)) });
      return Promise.resolve();
    });
    made.events.undoCheckIn.mockRejectedValue(new CheckInKeptError());
    await show(made);
    click("Check in");
    // An admin makes them a player while the line is up; the Undo is refused by the policies.
    const said = await screen.findByText("Marcus Bell checked in.");
    clock = new Date(NOW.getTime() + 3_000);
    const undo = within(said.closest("li")!).getByRole("button", { name: "Undo" });
    await waitFor(() => expect(undo).toBeEnabled(), { timeout: 3_000 });
    fireEvent.click(undo);
    await waitFor(() => expect(made.events.undoCheckIn).toHaveBeenCalledWith("e2", "u-marcus"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Marcus BellYou aren't an organizer any more, so nothing was saved.");
    vi.restoreAllMocks();
  });

  it("still hears that the night changed when it did, and they are still an organizer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = during();
    Object.assign(made.organize, { stillOrganizer: vi.fn(() => Promise.resolve(true)) });
    made.organize.setResult.mockRejectedValue(new StaleError());
    await show(made);
    fireEvent.click(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That changed on another phone before this got there, so nothing was written.");
    vi.restoreAllMocks();
  });

  it("is told so in place of the server's own words when it can't ask about pairing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = during();
    made.functions.nightStatus.mockRejectedValue(new FunctionError("not-staff", "Only an organizer or an admin can do this."));
    await show(made);
    const rounds = within(screen.getByRole("region", { name: "Rounds" }));
    expect(await rounds.findByRole("alert")).toHaveTextContent(
      "You aren't an organizer any more, so this meetup can't be paired or closed from here. If that's a mistake, ask an admin.",
    );
    expect(rounds.getByRole("alert")).not.toHaveTextContent("It said");
    vi.restoreAllMocks();
  });
});

describe("cancelling a night, and a night in another year", () => {
  it("offers no cancelling of a draft, which is deleted instead: nobody has seen it", async () => {
    await show(fakes({ nights: [night("draft")] }));
    expect(screen.queryByRole("button", { name: "Cancel the meetup" })).toBeNull();
    expect(screen.getByRole("button", { name: "Delete this draft" })).toBeInTheDocument();
  });

  it("offers it for an open night before round 1, and reopening a cancelled one", async () => {
    const made = await show();
    click("Cancel the meetup");
    click("Yes, cancel it");
    await waitFor(() => expect(made.organize.setNightStatus).toHaveBeenCalledWith("e2", "cancelled"));
    cleanup();
    const reopened = await show(fakes({ nights: [night("cancelled")], details: null }));
    click("Reopen it");
    await waitFor(() => expect(reopened.organize.setNightStatus).toHaveBeenCalledWith("e2", "open"));
  });

  it("says the year at the top of a night in another year", async () => {
    await show(fakes({ nights: [{ ...night("draft"), startsAt: "2027-11-20T00:00:00Z" }] }));
    expect(screen.getByText("Date", { selector: "dt span" }).closest("dt")!.nextElementSibling).toHaveTextContent(/^Friday, November 19, 2027$/);
    expect(screen.getByText(/^Draft$/)).toBeInTheDocument();
    // The organizer's page still says when check-in opens, beside the time: a player's screen says it on their own card.
    expect(screen.getByText("Time", { selector: "dt span" }).closest("dt")!.nextElementSibling).toHaveTextContent(/ · check-in from /);
  });
});

describe("where the keyboard goes after a tap on a result row", () => {
  const during = () => fakes({ details: duringRound1, nightStatus: status({ canPair: false, roundsPaired: 1, nextRound: 2, checkedIn: 9, blockers: [] }) });
  const withBoard3 = (result: Board["result"]): Tonight => ({
    ...duringRound1,
    rounds: [{ ...busyRound, boards: busyRound.boards.map((b) => (b.board === 3 ? { ...b, result, status: "final" as const } : b)) }],
  });
  /** The row's first line, which says which board it is. */
  const titleOf = (n: number) => row(n).querySelector("p")!;
  const press = (button: HTMLElement) => {
    button.focus();
    fireEvent.click(button);
  };

  it("puts it on what a result just set, then on the row once that is undone, never on the page", async () => {
    const made = during();
    made.organize.setResult.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue(withBoard3("1-0"));
      return Promise.resolve();
    });
    made.organize.reopenGame.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue(duringRound1);
      return Promise.resolve();
    });
    await show(made);
    press(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
    await waitFor(() => expect(document.activeElement).toBe(within(row(3)).getByRole("status")));
    expect(document.activeElement).toHaveTextContent("Board 3 set to 1-0.");
    clock = new Date(NOW.getTime() + 3_000);
    await waitFor(() => expect(within(row(3)).getByRole("button", { name: "Undo" })).toBeEnabled(), { timeout: 3_000 });
    press(within(row(3)).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(row(3)).toHaveTextContent("No result yet."));
    await waitFor(() => expect(document.activeElement).toBe(titleOf(3)));
    expect(titleOf(3)).toHaveTextContent(/^Board 3 W Walk-in Wes v B Ana Silva/);
  });

  it("puts it on what correcting means, and back on Correct it after Go back", async () => {
    await show(during());
    press(within(row(4)).getByRole("button", { name: "Correct it" }));
    await waitFor(() => expect(document.activeElement).toHaveTextContent("A changed result works everyone's ratings out again."));
    press(within(row(4)).getByRole("button", { name: "Go back" }));
    await waitFor(() => expect(document.activeElement).toBe(within(row(4)).getByRole("button", { name: "Correct it" })));
  });

  it("puts it on what a forfeit means, and back on Someone didn't play when it was played after all", async () => {
    await show(during());
    press(within(row(3)).getByRole("button", { name: "Someone didn't play" }));
    await waitFor(() => expect(document.activeElement).toHaveTextContent("A game that wasn't played gives its point without moving anyone's rating."));
    press(within(row(3)).getByRole("button", { name: "It was played after all" }));
    await waitFor(() => expect(document.activeElement).toBe(within(row(3)).getByRole("button", { name: "Someone didn't play" })));
  });

  it("puts it on the row when the write is refused, and the row is as it was", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = during();
    made.organize.setResult.mockRejectedValue(new StaleError());
    await show(made);
    press(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
    await screen.findByRole("alert");
    await waitFor(() => expect(document.activeElement).toBe(titleOf(3)));
    vi.restoreAllMocks();
  });

  it("puts it on the row once a no-show claim is settled", async () => {
    const made = during();
    await show(made);
    press(within(row(2)).getByRole("button", { name: /^Uphold/ }));
    await waitFor(() => expect(made.organize.settleClaim).toHaveBeenCalledWith("c1", true));
    await waitFor(() => expect(document.activeElement).toBe(titleOf(2)));
  });
});

// Every other tap on the page left the keyboard at the top of a page several screens long.
// A tap here is a click with nothing focused, as a phone's is; a browser drops the keyboard to
// the page too when the button it was on is switched off while the write is in flight.
describe("where the keyboard goes after the organizer's other taps", () => {
  const press = (button: HTMLElement) => {
    button.focus();
    fireEvent.click(button);
  };
  const keyboardOn = (element: HTMLElement) => waitFor(() => expect(document.activeElement).toBe(element));

  it("puts it on the night's line once the night is opened, cancelled or reopened", async () => {
    const made = fakes({ nights: [night("draft")] });
    const becomes = (to: OrganizerNight["status"]) => () => {
      made.organize.loadNight.mockResolvedValue(night(to));
      return Promise.resolve();
    };
    made.organize.setNightStatus.mockImplementationOnce(becomes("open")).mockImplementationOnce(becomes("cancelled")).mockImplementationOnce(becomes("open"));
    await show(made);
    press(screen.getByRole("button", { name: "Open it" }));
    await keyboardOn(await screen.findByText("Open. Players see it on the Meetup screen."));
    click("Cancel the meetup");
    click("Yes, cancel it");
    await keyboardOn(await screen.findByText("Cancelled. Players see that it's off."));
    click("Reopen it");
    await keyboardOn(await screen.findByText("Open. Players see it on the Meetup screen."));
  });

  it("puts it on the new round's results once a round is paired, which the page now leads with", async () => {
    const made = fakes();
    made.functions.pairRound.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [busyRound] });
      made.functions.nightStatus.mockResolvedValue(status({ canPair: false, roundsPaired: 1, nextRound: 2 }));
      return Promise.resolve({ eventId: "e2", created: true, round: { id: "r1", number: 1, boards: [] } });
    });
    await show(made);
    press(screen.getByRole("button", { name: "Pair round 1" }));
    await keyboardOn(await screen.findByRole("heading", { name: "Results, round 1" }));
  });

  it("puts it on Pair round 1 once the pairing is taken back, for a late arrival", async () => {
    const untouched: Round = { number: 1, boards: [board(1, ellie, priya), board(2, marcus, null, { result: "+/-", status: "final" })] };
    const made = fakes({ details: { ...duringRound1, rounds: [untouched] }, nightStatus: status({ canPair: false, roundsPaired: 1, nextRound: 2 }) });
    made.functions.unpairRound.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [] });
      made.functions.nightStatus.mockResolvedValue(status({ checkedIn: 9 }));
      return Promise.resolve({ eventId: "e2", round: 1, deleted: true });
    });
    await show(made);
    click("Undo the pairing, for a late arrival");
    click("Yes, undo the pairing");
    await keyboardOn(await screen.findByRole("button", { name: "Pair round 1" }));
  });

  it("puts it on the line a check-in leaves, and on the player's row back in its list once that is undone", async () => {
    const made = fakes();
    made.events.checkIn.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue({ ...beforeRound1, attendees: [ellie, priya, marcus].map((who) => attendee(who, true)) });
      return Promise.resolve();
    });
    made.events.undoCheckIn.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue(beforeRound1);
      return Promise.resolve();
    });
    await show(made);
    press(screen.getByRole("button", { name: "Check in" }));
    const line = await screen.findByText("Marcus Bell checked in.");
    await keyboardOn(line);
    clock = new Date(NOW.getTime() + 3_000);
    const undo = within(line.closest("li")!).getByRole("button", { name: "Undo" });
    await waitFor(() => expect(undo).toBeEnabled(), { timeout: 3_000 });
    press(undo);
    await waitFor(() => expect(made.events.undoCheckIn).toHaveBeenCalledWith("e2", "u-marcus"));
    const row = await screen.findByText("Marcus Bell (1810)");
    await keyboardOn(row.closest("li")!);
    expect(document.activeElement).toHaveTextContent(/^Marcus Bell \(1810\)Check in$/);
  });

  it("puts it on the line that says who was marked as left", async () => {
    const made = fakes({ details: duringRound1, nightStatus: status({ canPair: false, roundsPaired: 1, nextRound: 2 }) });
    made.events.undoCheckIn.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue({
        ...duringRound1,
        attendees: duringRound1.attendees.map((person) => (person.userId === "u-ellie" ? { ...person, checkedIn: false, leftAfterRound: 1 } : person)),
      });
      return Promise.resolve();
    });
    await show(made);
    press(screen.getByRole("button", { name: "Mark as left: Ellie Park" }));
    await keyboardOn(await screen.findByText("Ellie Park marked as left."));
  });

  it("puts it on the first member found when Find is used, and on the line once they are checked in", async () => {
    const made = fakes({
      members: [
        { userId: "u-wes", displayName: "Walk-in Wes", rating: null },
        { userId: "u-ellie", displayName: "Ellie Park", rating: 1180 },
      ],
    });
    made.events.checkIn.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue({ ...beforeRound1, attendees: [...beforeRound1.attendees, attendee(wes, true, false)] });
      return Promise.resolve();
    });
    await show(made);
    fireEvent.change(screen.getByLabelText("Check in someone else"), { target: { value: "wes" } });
    press(screen.getByRole("button", { name: "Find" }));
    const found = await screen.findByRole("list", { name: "Members found" });
    await keyboardOn(within(found).getAllByRole("listitem")[0]!);
    expect(document.activeElement).toHaveTextContent(/^Walk-in Wes/);
    press(within(found).getByRole("button", { name: "Check in" }));
    await keyboardOn(await screen.findByText("Walk-in Wes checked in."));
  });

  it("says nobody was found where the keyboard goes, and leaves it in the field when the search was made from there", async () => {
    const made = await show();
    const field = screen.getByLabelText("Check in someone else");
    fireEvent.change(field, { target: { value: "zed" } });
    press(screen.getByRole("button", { name: "Find" }));
    await keyboardOn(await screen.findByText("Nobody by that name has an account."));
    // Enter in the field: the keyboard stays there, for the next name.
    field.focus();
    fireEvent.change(field, { target: { value: "zeb" } });
    fireEvent.submit(field);
    await waitFor(() => expect(made.organize.findMembers).toHaveBeenCalledWith("zeb"));
    await act(() => Promise.resolve());
    expect(document.activeElement).toBe(field);
  });

  it("puts it on the line a bye given leaves, and on giving one again once that is undone", async () => {
    const made = fakes({ details: { ...beforeRound1, byeRequests: [] } });
    const requestBye = vi.fn(() => Promise.resolve());
    const withdrawBye = vi.fn(() => Promise.resolve());
    Object.assign(made.events, { requestBye, withdrawBye });
    await show(made);
    fireEvent.change(screen.getByLabelText("Give someone a bye"), { target: { value: "u-ellie" } });
    fireEvent.change(screen.getByLabelText("Which round"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Sit them out" }));
    const line = await screen.findByText("Ellie Park sits round 1 out.");
    await keyboardOn(line);
    clock = new Date(NOW.getTime() + 3_000);
    const undo = within(line.closest("li")!).getByRole("button", { name: "Undo" });
    await waitFor(() => expect(undo).toBeEnabled(), { timeout: 3_000 });
    fireEvent.click(undo);
    await waitFor(() => expect(withdrawBye).toHaveBeenCalledWith("e2", "u-ellie", 1));
    await keyboardOn(screen.getByLabelText("Give someone a bye"));
  });

  it("puts it on the night's line once the night is closed, after the sheet has given the page back", async () => {
    const made = fakes({ details: { ...duringRound1, rounds: [settledRound] }, nightStatus: status({ canPair: true, roundsPaired: 1, nextRound: 2 }) });
    made.functions.closeNight.mockImplementationOnce(() => {
      made.organize.loadNight.mockResolvedValue(night("closed"));
      return Promise.resolve({ eventId: "e2", closed: true, rounds: 1, results: [] });
    });
    await show(made);
    const opener = within(screen.getByRole("region", { name: "Close the meetup" })).getByRole("button", { name: "Close the meetup" });
    press(opener);
    press(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Close the meetup" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    const line = screen.getByText(/^Closed after 1 of 5 rounds\./);
    await keyboardOn(line);
    expect(line.closest("[inert]")).toBeNull();
  });

  it("puts it on the message when an Undo is refused and its row has gone, and back on the page's first section after OK", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const withBoard3: Round = { ...busyRound, boards: busyRound.boards.map((b) => (b.board === 3 ? { ...b, result: "1-0" as const, status: "final" as const } : b)) };
    const made = fakes({ details: duringRound1, nightStatus: status({ canPair: false, roundsPaired: 1, nextRound: 2, checkedIn: 9 }) });
    made.organize.setResult.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [withBoard3] });
      return Promise.resolve();
    });
    // Another phone pairs round 2 on that result before the Undo gets there.
    made.organize.reopenGame.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue({ ...duringRound1, rounds: [withBoard3, { number: 2, boards: [{ ...board(1, wes, sam), gameId: "g21" }] }] });
      return Promise.reject(new PairedOnError());
    });
    await show(made);
    press(within(row(3)).getByRole("button", { name: "Walk-in won 1-0" }));
    await waitFor(() => expect(row(3)).toHaveTextContent("Final: Walk-in Wes won (1-0)."));
    clock = new Date(NOW.getTime() + 3_000);
    await waitFor(() => expect(within(row(3)).getByRole("button", { name: "Undo" })).toBeEnabled(), { timeout: 3_000 });
    press(within(row(3)).getByRole("button", { name: "Undo" }));
    const said = await screen.findByText("The next round has been paired on this result since, so it stays. If it's wrong, correct it under Earlier rounds.");
    // Round 1 is under Earlier rounds now, folded away: what is said takes the keyboard.
    await keyboardOn(said.closest<HTMLElement>("[role='alert']")!);
    expect(screen.getByRole("region", { name: "Results, round 2" })).toBeInTheDocument();
    press(screen.getByRole("button", { name: "OK" }));
    expect(screen.queryByText(/The next round has been paired on this result since/)).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Results, round 2" }));
    vi.restoreAllMocks();
  });

  it("puts it on the message when a check-in is refused, and back on that Check in after OK", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let refuse = () => undefined as void;
    const made = fakes();
    made.events.checkIn.mockImplementationOnce(() => new Promise((_, reject) => (refuse = () => reject(new StaleError()))));
    await show(made);
    const checkIn = screen.getByRole("button", { name: "Check in" });
    press(checkIn);
    // A browser drops the keyboard to the page when the button it is on is switched off.
    await waitFor(() => expect(checkIn).toBeDisabled());
    checkIn.blur();
    refuse();
    const said = await screen.findByRole("alert");
    await keyboardOn(said);
    expect(said).toHaveTextContent("Marcus BellThat changed on another phone before this got there");
    press(screen.getByRole("button", { name: "OK" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(checkIn);
    vi.restoreAllMocks();
  });

  it("puts it on the page's first section after OK when the tap left nothing that had it, as on a phone", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = fakes();
    made.events.checkIn.mockRejectedValueOnce(new StaleError());
    await show(made);
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));
    await keyboardOn(await screen.findByRole("alert"));
    press(screen.getByRole("button", { name: "OK" }));
    // Before round 1 the page leads with check-in, then Rounds, whose heading takes it.
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Rounds" }));
    vi.restoreAllMocks();
  });

  it("leaves it where it is when it is somewhere: in the field being typed in while a check-in goes through", async () => {
    let answer = () => undefined as void;
    const made = fakes();
    made.events.checkIn.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = () => {
            made.events.loadNight.mockResolvedValue({ ...beforeRound1, attendees: [ellie, priya, marcus].map((who) => attendee(who, true)) });
            resolve();
          };
        }),
    );
    await show(made);
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));
    const field = screen.getByLabelText("Check in someone else");
    field.focus();
    answer();
    await screen.findByText("Marcus Bell checked in.");
    await act(() => Promise.resolve());
    expect(document.activeElement).toBe(field);
  });
});

describe("a casual night", () => {
  const casualNight: OrganizerNight = { ...night("open"), name: "Casual Thursday", format: "casual", rounds: null, seasonId: null };
  const here = [ellie, priya, marcus, dee, wes].map((who) => attendee(who, true));
  const unpaired: Tonight = { night: casualNight, attendees: here, rounds: [], final: null };
  const paired: Tonight = {
    ...unpaired,
    rounds: [{ number: 1, boards: [board(1, priya, marcus), board(2, dee, ellie)] }],
  };
  const withCasual = (details: Tonight, row: OrganizerNight = casualNight) => {
    const made = fakes({ nights: [row], details, nightStatus: status({ format: "casual", canPair: false, nextRound: null }) });
    const organize = { ...made.organize, pairCasualNight: vi.fn(() => Promise.resolve()), closeCasualNight: vi.fn(() => Promise.resolve()) };
    return { ...made, organize };
  };

  it("says who is in and pairs everyone with Pair now, and offers no Swiss rounds or results", async () => {
    const made = withCasual(unpaired);
    await show(made);
    const casual = await screen.findByRole("region", { name: "Social meetup" });
    expect(casual).toHaveTextContent("5 checked in.");
    expect(casual).toHaveTextContent("gets a board by club rating, by itself");
    expect(screen.queryByRole("button", { name: /^Pair round/ })).toBeNull();
    expect(screen.queryByRole("region", { name: /^Results, round/ })).toBeNull();
    click("Pair now", casual);
    await waitFor(() => expect(made.organize.pairCasualNight).toHaveBeenCalledWith("e2"));
  });

  it("offers no Pair now before the start time: nothing starts early, and the clock pairs then", async () => {
    const later = { ...casualNight, startsAt: new Date(Date.now() + 60 * 60_000).toISOString() };
    await show(withCasual({ ...unpaired, night: later }, later));
    const casual = await screen.findByRole("region", { name: "Social meetup" });
    expect(casual).toHaveTextContent("5 checked in.");
    expect(casual).toHaveTextContent("gets a board by club rating, by itself");
    expect(within(casual).queryByRole("button", { name: "Pair now" })).toBeNull();
    expect(casual).not.toHaveTextContent("Two players need to be checked in to pair.");
  });

  it("asks for two before it can pair", async () => {
    await show(withCasual({ ...unpaired, attendees: [attendee(ellie, true), attendee(priya, false)] }));
    const casual = await screen.findByRole("region", { name: "Social meetup" });
    expect(casual).toHaveTextContent("Two players need to be checked in to pair.");
    expect(within(casual).queryByRole("button", { name: "Pair now" })).toBeNull();
  });

  it("shows where everyone starts and who has no board, then closes with no table", async () => {
    const made = withCasual(paired);
    await show(made);
    const casual = await screen.findByRole("region", { name: "Social meetup" });
    expect(casual).toHaveTextContent("Without a board: Walk-in Wes. They play the next person to check in.");
    // What to do about a player who was paired and is not in the room.
    expect(casual).toHaveTextContent("Mark that player as left within 15 minutes of the pairing, and their opponent plays the next arrival.");
    expect(casual).toHaveTextContent("Priya Raman");
    expect(within(casual).queryByRole("button", { name: "Pair now" })).toBeNull();
    const close = screen.getByRole("region", { name: "Close the meetup" });
    expect(close).toHaveTextContent("A social meetup has no table to write.");
    click("Close the meetup", close);
    const sheet = await screen.findByRole("alertdialog");
    expect(sheet).toHaveTextContent("Close Casual Thursday?");
    click("Close the meetup", sheet);
    await waitFor(() => expect(made.organize.closeCasualNight).toHaveBeenCalledWith("e2"));
  });

  it("closed, keeps who played whom: no table to work out and no result to correct", async () => {
    const closed: OrganizerNight = { ...casualNight, status: "closed" };
    await show(withCasual({ ...paired, night: closed }, closed));
    expect(await screen.findByText("Closed. A social meetup has no results and no table: it keeps who played whom.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See who played whom" })).toHaveAttribute("href", "/nights/e2");
    expect(screen.queryByRole("button", { name: "Work the table out again" })).toBeNull();
    expect(screen.queryByText("Correct a result")).toBeNull();
    expect(screen.queryByRole("link", { name: /final table/ })).toBeNull();
    expect(document.body).not.toHaveTextContent("Closed after its one round");
    expect(document.body).not.toHaveTextContent("season points");
  });

  it("says nothing about a result when a player is marked as left: a casual game takes none", async () => {
    const made = withCasual(paired);
    made.events.undoCheckIn.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue({
        ...paired,
        attendees: paired.attendees.map((person) => (person.userId === "u-priya" ? { ...person, checkedIn: false, leftAfterRound: 1 } : person)),
      });
      return Promise.resolve();
    });
    await show(made);
    click("Mark as left: Priya Raman");
    expect(await screen.findByText("Priya Raman marked as left.")).toHaveAttribute("role", "status");
    await screen.findByRole("heading", { name: "Left · 1" });
    expect(screen.queryByText(/had a result/)).toBeNull();
    expect(screen.queryByText(/still has no result/)).toBeNull();
  });
});

describe("a social meetup that keeps finding games: the organizer's map", () => {
  const roomNight: OrganizerNight = { ...night("open"), name: "Social Sunday", format: "casual", rounds: null, seasonId: null, boards: 6 };
  const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
  /** Two games on, Ana waiting at board 3 for 6 minutes, board 4 in use without the app, 5 and 6 free; Kim, Sam and Wes in no game. */
  const room: Tonight = {
    night: roomNight,
    attendees: [ellie, priya, marcus, dee, wes, ana, sam, kim].map((who) => attendee(who, true)),
    rounds: [{ number: 1, boards: [board(1, priya, marcus, { pairedAt: ago(34) }), board(2, dee, ellie, { pairedAt: ago(0) })] }],
    final: null,
    looking: [{ userId: "u-ana", board: 3, since: ago(6) }],
    inUse: [4],
  };
  const withRoom = (details: Tonight = room, row: OrganizerNight = roomNight) => {
    const made = fakes({ nights: [row], details, nightStatus: status({ format: "casual", canPair: false, nextRound: null }) });
    const organize = {
      ...made.organize,
      pairCasualNight: vi.fn(() => Promise.resolve()),
      closeCasualNight: vi.fn(() => Promise.resolve()),
      roomTap: vi.fn<(eventId: string, tap: OrganizerTap) => Promise<string | null>>(() => Promise.resolve("t1")),
      takeBackRoomTap: vi.fn<(eventId: string, tapId: string) => Promise<void>>(() => Promise.resolve()),
    };
    return { ...made, organize };
  };
  const theRoom = () => screen.findByRole("region", { name: "Social meetup" });

  it("shows the boards as a map in place of where everyone starts, and who has waited", async () => {
    await show(withRoom());
    const casual = await theRoom();
    expect(casual).toHaveTextContent("Waited 6 min");
    expect(casual).toHaveTextContent("Ana Silva, board 3");
    // Said to a screen reader as it changes, and the button says who it is for.
    expect(within(casual).getByText("Waited 6 min").closest("[role='status']")).not.toBeNull();
    expect(within(casual).getByRole("button", { name: "Seat someone" })).toHaveAccessibleDescription("Ana Silva, board 3");
    const boards = within(casual).getByRole("list", { name: "Boards · 2 free" });
    expect(within(boards).getAllByRole("button").map((tile) => tile.getAttribute("aria-label"))).toEqual([
      "Board 1, Priya Raman and Marcus Bell playing",
      "Board 2, Dee Okafor and Ellie Park playing",
      "Board 3, Ana Silva waiting for 6 minutes",
      "Board 4, in use without the app",
      "Board 5, free",
      "Board 6, free",
    ]);
    expect(casual).toHaveTextContent("A board with minutes has someone waiting. Tap any board to say what you see there.");
    expect(within(casual).getByRole("button", { name: "Not in a game · 3" })).toBeEnabled();
    expect(casual).not.toHaveTextContent("Where everyone starts");
    expect(casual).not.toHaveTextContent("Without a board:");
  });

  it("stays calm while nobody has waited 5 minutes or is without a board, and names who has no board first", async () => {
    await show(withRoom({ ...room, looking: [{ userId: "u-ana", board: 3, since: ago(4) }] }));
    const calm = await theRoom();
    expect(calm).toHaveTextContent("Nothing needs you.");
    expect(calm).toHaveTextContent("Nobody has waited 5 minutes or is without a board.");
    expect(within(calm).queryByRole("button", { name: "Seat someone" })).toBeNull();
    cleanup();
    const inLine = [{ userId: "u-kim", board: null, since: ago(4) }, { userId: "u-sam", board: null, since: ago(2) }];
    await show(withRoom({ ...room, looking: [...inLine, ...room.looking!] }));
    const full = await theRoom();
    expect(full).toHaveTextContent("No board · 4 min");
    expect(full).toHaveTextContent("Kim Ito and 1 more");
    expect(full).toHaveTextContent("End a finished game and the board is theirs.");
    expect(within(full).queryByRole("button", { name: "Seat someone" })).toBeNull();
  });

  it("seats someone with the one who has waited, says so where the tap was, and Undo takes it back", async () => {
    const made = withRoom();
    await show(made);
    click("Seat someone", await theRoom());
    const tray = await screen.findByRole("dialog", { name: "Board 3" });
    expect(tray).toHaveTextContent("Ana Silva has waited 6 minutes for a game.");
    expect(tray).toHaveTextContent("Seat someone with Ana Silva");
    expect(within(tray).getAllByRole("button").map((button) => button.textContent)).toEqual(["Close", "Kim Ito", "Sam Lee", "Walk-in Wes", "Ana Silva isn't waiting any more"]);
    click("Sam Lee", tray);
    await waitFor(() => expect(made.organize.roomTap).toHaveBeenCalledWith("e2", { kind: "seat", board: 3, playerId: "u-sam", withId: "u-ana" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const said = await screen.findByText("Sam Lee plays Ana Silva at board 3.");
    expect(said).toHaveAttribute("role", "status");
    clock = new Date(NOW.getTime() + 3_000);
    const undo = within(said.closest<HTMLElement>(".just-done")!).getByRole("button", { name: "Undo" });
    await waitFor(() => expect(undo).toBeEnabled(), { timeout: 3_000 });
    fireEvent.click(undo);
    await waitFor(() => expect(made.organize.takeBackRoomTap).toHaveBeenCalledWith("e2", "t1"));
  });

  it("finds a game for someone not in a game, and says where the app put them once it has looked again", async () => {
    const made = withRoom();
    made.organize.roomTap.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue({ ...room, looking: [...room.looking!, { userId: "u-kim", board: 5, since: ago(0) }] });
      return Promise.resolve("t2");
    });
    await show(made);
    click("Not in a game · 3", await theRoom());
    const tray = await screen.findByRole("dialog", { name: "Not in a game" });
    expect(tray).toHaveTextContent("Checked in, not playing and not waiting.");
    expect(tray).toHaveTextContent("Find a game for");
    click("Kim Ito", tray);
    await waitFor(() => expect(made.organize.roomTap).toHaveBeenCalledWith("e2", { kind: "find_for", playerId: "u-kim" }));
    expect(await screen.findByText("Kim Ito waits at board 5.")).toHaveAttribute("role", "status");
  });

  it("offers the one tap that fits each board, and sends it", async () => {
    const made = withRoom();
    await show(made);
    const casual = await theRoom();
    const taps: [tile: string, line: string, button: string, tap: OrganizerTap][] = [
      ["Board 1, Priya Raman and Marcus Bell playing", "Priya Raman and Marcus Bell, playing for 34 minutes.", "Their game is over", { kind: "end", gameId: "g1" }],
      ["Board 4, in use without the app", "In use without the app. Nobody is sent here.", "It's free again", { kind: "free", board: 4 }],
      ["Board 5, free", "Free, as far as the app knows.", "Someone is playing here", { kind: "mark", board: 5 }],
      ["Board 3, Ana Silva waiting for 6 minutes", "Ana Silva has waited 6 minutes for a game.", "Ana Silva isn't waiting any more", { kind: "drop", playerId: "u-ana" }],
    ];
    for (const [tile, line, button, tap] of taps) {
      await waitFor(() => expect(within(casual).getByRole("button", { name: tile })).toBeEnabled());
      click(tile, casual);
      const tray = await screen.findByRole("dialog");
      expect(tray).toHaveTextContent(line);
      click(button, tray);
      await waitFor(() => expect(made.organize.roomTap).toHaveBeenLastCalledWith("e2", tap));
    }
    expect(made.organize.roomTap).toHaveBeenCalledTimes(4);
  });

  it("says where a tap left the room only once the page has looked after it, not from a look already on its way", async () => {
    const made = withRoom();
    let answer: (tapId: string) => void = () => undefined;
    made.organize.roomTap.mockImplementationOnce(() => new Promise<string>((resolve) => (answer = resolve)));
    await show(made);
    click("Board 1, Priya Raman and Marcus Bell playing", await theRoom());
    click("Their game is over", await screen.findByRole("dialog"));
    await waitFor(() => expect(made.organize.roomTap).toHaveBeenCalled());
    // A look lands while the tap is on its way: it read the room before the tap.
    const looked = made.events.loadNight.mock.calls.length;
    made.events.loadNight.mockResolvedValue({ ...room });
    fireEvent.click(screen.getByRole("button", { name: "Look again", hidden: true }));
    await waitFor(() => expect(made.events.loadNight.mock.calls.length).toBeGreaterThan(looked));
    await waitFor(() => expect(screen.getByRole("button", { name: "Look again", hidden: true })).toBeEnabled());
    // The tap answers while the page's own look after it is still on its way.
    let after: (details: Tonight) => void = () => undefined;
    made.events.loadNight.mockImplementationOnce(() => new Promise<Tonight>((resolve) => (after = resolve)));
    answer("t1");
    expect(await screen.findByText("Board 1's game is over.")).toHaveAttribute("role", "status");
    after({ ...room, rounds: [{ number: 1, boards: room.rounds[0]!.boards.filter((game) => game.board !== 1) }] });
    expect(await screen.findByText("Board 1 is free.")).toHaveAttribute("role", "status");
  });

  it("takes a tap made just after the last game ends: the page does not move under the organizer when none is on", async () => {
    const made = withRoom();
    await show(made);
    await theRoom();
    // The two games end on the players' phones, and the page looks again.
    made.events.loadNight.mockResolvedValue({ ...room, rounds: [{ number: 1, boards: [] }] });
    fireEvent.click(screen.getByRole("button", { name: "Look again", hidden: true }));
    await waitFor(async () => expect(within(await theRoom()).getByRole("list", { name: "Boards · 4 free" })).toBeInTheDocument());
    click("Board 5, free", await theRoom());
    click("Someone is playing here", await screen.findByRole("dialog"));
    await waitFor(() => expect(made.organize.roomTap).toHaveBeenCalledWith("e2", { kind: "mark", board: 5 }));
  });

  it("says the room changed on another phone when a tap changed nothing, and shows it as it stands", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const made = withRoom();
    made.organize.roomTap.mockResolvedValueOnce(null);
    await show(made);
    click("Board 5, free", await theRoom());
    const looked = made.events.loadNight.mock.calls.length;
    click("Someone is playing here", await screen.findByRole("dialog"));
    expect(await screen.findByRole("alert")).toHaveTextContent("That changed on another phone before this got there");
    await waitFor(() => expect(made.events.loadNight.mock.calls.length).toBeGreaterThan(looked));
    expect(screen.queryByText("Board 5 is marked in use.")).toBeNull();
  });

  it("asks before marking a player in a game as left, since Undo can't bring the game back, and says the app stops finding them games", async () => {
    const made = withRoom();
    // The database ends her game: the store reads only the games on now.
    made.events.undoCheckIn.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue({
        ...room,
        attendees: room.attendees.map((person) => (person.userId === "u-priya" ? { ...person, checkedIn: false, leftAfterRound: 1 } : person)),
        rounds: [{ number: 1, boards: room.rounds[0]!.boards.filter((game) => game.board !== 1) }],
      });
      return Promise.resolve();
    });
    await show(made);
    click("Mark as left: Priya Raman");
    let tray = await screen.findByRole("dialog", { name: "Mark as left" });
    expect(tray).toHaveTextContent("Priya Raman plays Marcus Bell at board 1.");
    expect(tray).toHaveTextContent("Their game is over once they are marked as left, even if they come back.");
    click("Close", tray);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(made.events.undoCheckIn).not.toHaveBeenCalled();
    click("Mark as left: Priya Raman");
    tray = await screen.findByRole("dialog", { name: "Mark as left" });
    click("Mark Priya Raman as left", tray);
    await waitFor(() => expect(made.events.undoCheckIn).toHaveBeenCalledWith("e2", "u-priya"));
    expect(await screen.findByText("Priya Raman marked as left. Board 1's game is over.")).toHaveAttribute("role", "status");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("region", { name: /^Here/ })).toHaveTextContent(
      "\"Mark as left\" for anyone who has gone: the app stops finding them games, and any game they're in ends. Players can say so from their own phones too.",
    );
  });

  it("marks someone in no game as left without asking: checking them in again is all Undo needs", async () => {
    const made = withRoom();
    await show(made);
    click("Mark as left: Kim Ito");
    await waitFor(() => expect(made.events.undoCheckIn).toHaveBeenCalledWith("e2", "u-kim"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says where a late arrival went, once the page has looked again", async () => {
    const coming = { ...room, attendees: [...room.attendees, attendee(lee, false)] };
    const made = withRoom(coming);
    made.events.checkIn.mockImplementationOnce(() => {
      made.events.loadNight.mockResolvedValue({
        ...room,
        attendees: [...room.attendees, attendee(lee, true)],
        looking: [...room.looking!, { userId: "u-lee", board: 5, since: ago(0) }],
      });
      return Promise.resolve();
    });
    await show(made);
    click("Check in", screen.getByRole("region", { name: /^Here/ }));
    expect(await screen.findByText("Lee Chen checked in, and waits at board 5.")).toHaveAttribute("role", "status");
  });

  it("says before the start that the app keeps finding games after the first", async () => {
    const later = { ...roomNight, startsAt: new Date(NOW.getTime() + 60 * 60_000).toISOString() };
    await show(withRoom({ ...room, night: later, rounds: [], looking: [], inUse: [] }, later));
    const casual = await theRoom();
    expect(casual).toHaveTextContent("8 checked in.");
    expect(casual).toHaveTextContent(
      "everyone checked in gets a board by club rating, by itself, or a place in line for the next one free. After that the app keeps finding games: players ask on their phones, and you can ask for anyone from the map.",
    );
    expect(casual).not.toHaveTextContent("With an odd number");
    expect(within(casual).queryByRole("list", { name: /^Boards/ })).toBeNull();
  });
});

describe("the next round by itself", () => {
  const playing = status({ roundsPaired: 1, nextRound: 2, checkedIn: 9, canPair: false, blockers: [{ kind: "unreported", boards: [1] }] });
  const withHold = (nightNow: OrganizerNight, nightStatus = playing, details: Tonight = duringRound1) => {
    const made = fakes({ nights: [nightNow], details, nightStatus });
    const organize = { ...made.organize, holdNextRound: vi.fn(() => Promise.resolve()) };
    return { ...made, organize };
  };

  it("says the next round pairs as soon as the last result is in, and Hold keeps it for the organizer", async () => {
    const made = withHold({ ...night("open"), autoRounds: true, nextRoundHeld: false });
    await show(made);
    const rounds = await screen.findByRole("region", { name: "Rounds" });
    expect(await within(rounds).findByText("Round 2 is paired as soon as the last result is in.")).toBeInTheDocument();
    expect(within(rounds).queryByRole("button", { name: "Start it now" })).toBeNull();
    click("Hold round 2", rounds);
    await waitFor(() => expect(made.organize.holdNextRound).toHaveBeenCalledWith("e2", true));
  });

  it("says a held round waits, and lets it pair by itself again", async () => {
    const made = withHold({ ...night("open"), autoRounds: true, nextRoundHeld: true });
    await show(made);
    const rounds = await screen.findByRole("region", { name: "Rounds" });
    expect(await within(rounds).findByText("Held: round 2 waits for you to pair it.")).toBeInTheDocument();
    expect(within(rounds).queryByRole("button", { name: "Hold round 2" })).toBeNull();
    click("Pair it by itself", rounds);
    await waitFor(() => expect(made.organize.holdNextRound).toHaveBeenCalledWith("e2", false));
  });

  it("offers the plain pair button once the round is over, and no Hold", async () => {
    const settled: Tonight = { ...duringRound1, rounds: [settledRound] };
    await show(withHold({ ...night("open"), autoRounds: true, nextRoundHeld: true }, status({ roundsPaired: 1, nextRound: 2, checkedIn: 9 }), settled));
    const rounds = await screen.findByRole("region", { name: "Rounds" });
    await within(rounds).findByRole("button", { name: "Pair round 2" });
    expect(within(rounds).getByText("Held: round 2 waits for you to pair it.")).toBeInTheDocument();
    expect(within(rounds).queryByRole("button", { name: "Hold round 2" })).toBeNull();
    expect(within(rounds).queryByRole("button", { name: "Pair it by itself" })).toBeNull();
  });

  it("offers no Hold on a night that pairs its rounds by hand", async () => {
    await show(withHold({ ...night("open"), autoRounds: false, nextRoundHeld: false }));
    const rounds = await screen.findByRole("region", { name: "Rounds" });
    await within(rounds).findByText("Board 1 has no result yet.");
    expect(within(rounds).queryByRole("button", { name: "Hold round 2" })).toBeNull();
    expect(within(rounds).queryByText(/as soon as the last result is in/)).toBeNull();
  });
});

describe("a night with accelerated pairings", () => {
  const IN_ROUNDS_1_AND_2 = "Accelerated pairings: in rounds 1 and 2 the top half by rating is paired as a point ahead. Scores are as played.";
  const OVER = "Accelerated pairings were for rounds 1 and 2. From round 3, pairing goes by the scores as played.";

  it("says so under the kind of night, before round 1 and while round 1 is played", async () => {
    await show(fakes({ nights: [{ ...night("open"), accelerated: true }] }));
    expect(await screen.findByText(IN_ROUNDS_1_AND_2)).toBeInTheDocument();
    cleanup();
    await show(fakes({ nights: [{ ...night("open"), accelerated: true }], details: duringRound1, nightStatus: status({ roundsPaired: 1, nextRound: 2 }) }));
    expect(await screen.findByText(IN_ROUNDS_1_AND_2)).toBeInTheDocument();
  });

  it("says the acceleration is over once round 2 is paired", async () => {
    const twoRounds: Tonight = { ...duringRound1, rounds: [settledRound, { ...settledRound, number: 2 }] };
    await show(fakes({ nights: [{ ...night("open"), accelerated: true }], details: twoRounds, nightStatus: status({ roundsPaired: 2, nextRound: 3 }) }));
    expect(await screen.findByText(OVER)).toBeInTheDocument();
    expect(screen.queryByText(IN_ROUNDS_1_AND_2)).toBeNull();
  });

  it("says nothing on a night without it", async () => {
    await show(fakes());
    await screen.findByRole("heading", { name: "Swiss night 2" });
    expect(screen.queryByText(/Accelerated pairings/)).toBeNull();
  });
});

describe("swapping two players' boards before they play", () => {
  const fresh: Round = {
    number: 1,
    pairing: "swiss",
    boards: [
      board(1, marcus, ellie),
      board(2, dee, priya),
      board(3, ana, sam, { result: "1-0", status: "final", reportedBy: "u-ana" }),
      board(4, lee, null, { result: "+/-", status: "final" }),
    ],
  };
  const withSwap = (round: Round = fresh) => {
    const made = fakes({ details: { ...duringRound1, rounds: [round] }, nightStatus: status({ roundsPaired: 1, nextRound: 2, canPair: false, checkedIn: 9 }) });
    const organize = { ...made.organize, swapPlayers: vi.fn(() => Promise.resolve()) };
    return { ...made, organize };
  };
  const rounds = () => screen.getByRole("region", { name: "Rounds" });
  const pick = (label: string, value: string) => fireEvent.change(within(rounds()).getByLabelText(label), { target: { value } });

  it("swaps two players on different boards once asked, naming the game each was seen on", async () => {
    const made = withSwap();
    await show(made);
    click("Swap two players", rounds());
    // Only the boards nobody has played on: board 3 has a report, and board 4 is the bye.
    const options = within(within(rounds()).getByLabelText("Swap")).getAllByRole("option").map((option) => option.textContent);
    expect(options).toEqual(["Who", "Marcus Bell, board 1, White", "Ellie Park, board 1, Black", "Dee Okafor, board 2, White", "Priya Raman, board 2, Black"]);
    pick("Swap", "g1:u-ellie");
    pick("With", "g2:u-priya");
    click("Swap them", rounds());
    expect(made.organize.swapPlayers).not.toHaveBeenCalled();
    expect(
      within(rounds()).getByText("Swap Ellie Park and Priya Raman? Ellie Park goes to board 2 with Black, and Priya Raman to board 1 with Black."),
    ).toBeInTheDocument();
    click("Yes, swap them", rounds());
    await waitFor(() => expect(made.organize.swapPlayers).toHaveBeenCalledWith({ gameId: "g1", userId: "u-ellie" }, { gameId: "g2", userId: "u-priya" }));
    await waitFor(() => expect(document.activeElement).toHaveTextContent("Round 1, all boards"));
  });

  it("flips a board's colours when its two players are picked", async () => {
    const made = withSwap();
    await show(made);
    click("Swap two players", rounds());
    pick("Swap", "g2:u-priya");
    expect(within(within(rounds()).getByLabelText("With")).getByRole("option", { name: "Dee Okafor, board 2, White (flip colours)" })).toBeInTheDocument();
    pick("With", "g2:u-dee");
    click("Flip colours", rounds());
    expect(within(rounds()).getByText("Flip the colours on board 2? Dee Okafor takes Black, and Priya Raman White.")).toBeInTheDocument();
    click("Go back", rounds());
    expect(made.organize.swapPlayers).not.toHaveBeenCalled();
    click("Flip colours", rounds());
    click("Yes, flip them", rounds());
    await waitFor(() => expect(made.organize.swapPlayers).toHaveBeenCalledWith({ gameId: "g2", userId: "u-priya" }, { gameId: "g2", userId: "u-dee" }));
  });

  it("says the boards changed when the database refuses, and swaps nothing", async () => {
    const made = withSwap();
    made.organize.swapPlayers.mockRejectedValue(new StaleError());
    await show(made);
    click("Swap two players", rounds());
    pick("Swap", "g1:u-marcus");
    pick("With", "g2:u-dee");
    click("Swap them", rounds());
    click("Yes, swap them", rounds());
    expect(await screen.findByText(/That changed on another phone before this got there/)).toBeInTheDocument();
  });

  it("is not offered on a round robin's round, nor once fewer than two players can be swapped", async () => {
    await show(withSwap({ ...fresh, pairing: "round_robin" }));
    expect(within(rounds()).queryByRole("button", { name: "Swap two players" })).toBeNull();
    cleanup();
    const played = { ...fresh, boards: fresh.boards.map((b) => ({ ...b, result: "1-0" as const, status: "final" as const })) };
    await show(withSwap(played));
    expect(within(rounds()).queryByRole("button", { name: "Swap two players" })).toBeNull();
  });

  it("is not offered by a store without it", async () => {
    await show(fakes({ details: { ...duringRound1, rounds: [fresh] }, nightStatus: status({ roundsPaired: 1, nextRound: 2, canPair: false }) }));
    expect(within(rounds()).queryByRole("button", { name: "Swap two players" })).toBeNull();
  });
});

describe("the results board on a night in rating sections", () => {
  const sectionsNight: Tonight = {
    ...duringRound1,
    night: { ...night("open"), splitRating: 1000 },
    sections: [
      { number: 1, label: "Open" },
      { number: 2, label: "Under 1000" },
    ],
    rounds: [
      {
        number: 1,
        boards: [
          board(1, marcus, dee, { section: 1, result: "1-0", status: "final" }),
          board(2, ellie, ana, { section: 1 }),
          board(3, kim, priya, { section: 2, result: "1-0", status: "flagged", reportedBy: "u-kim", disputedAs: "It was a draw (1/2-1/2)." }),
          board(4, sam, lee, { section: 2, result: "0-1", status: "final" }),
          board(5, wes, null, { section: 2, result: "+/-", status: "final" }),
        ],
      },
    ],
  };
  const during = (details = sectionsNight) =>
    fakes({ details, nightStatus: status({ canPair: false, roundsPaired: 1, nextRound: 2, checkedIn: 9, blockers: [] }) });

  it("lists Open's boards, then Under's, each section's latest round under its name with what needs the organizer in it", async () => {
    await show(during());
    // Each section has its own latest round, so its own results board.
    const [first, second] = screen.getAllByRole("region", { name: "Results, round 1" });
    const open = within(first!).getByRole("region", { name: "Open" });
    const under = within(second!).getByRole("region", { name: "Under 1000" });
    expect(within(open).getByRole("status")).toHaveTextContent("Needs you: 1 with no result yet (board 2).");
    expect(within(under).getByRole("status")).toHaveTextContent("Needs you: 1 disputed (board 3).");
    // The boards keep the numbers the server gave them, and Open comes first.
    expect(within(open).getAllByRole("listitem").map((item) => item.textContent?.slice(0, 7))).toEqual(["Board 1", "Board 2"]);
    expect(within(under).getAllByRole("listitem").map((item) => item.textContent?.slice(0, 7))).toEqual(["Board 3", "Board 4"]);
    expect(open.compareDocumentPosition(under) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("lists the earlier rounds section by section too", async () => {
    const settledFirst: Round = {
      number: 1,
      boards: sectionsNight.rounds[0]!.boards.map((b) => ({ ...b, status: "final" as const, result: b.result ?? "1-0", disputedAs: null })),
    };
    const round2: Round = { number: 2, boards: sectionsNight.rounds[0]!.boards.map((b) => ({ ...b, gameId: `r2${b.gameId}` })) };
    await show(during({ ...sectionsNight, rounds: [settledFirst, round2] }));
    fireEvent.click(screen.getByText("Earlier rounds, to correct", { selector: "summary" }));
    const earlier = screen.getByRole("region", { name: "Results, round 1" });
    expect(within(earlier).getByRole("region", { name: "Open" })).toBeInTheDocument();
    expect(within(within(earlier).getByRole("region", { name: "Under 1000" })).getByRole("status")).toHaveTextContent(
      "Every game has a result.",
    );
  });

  it("gives each section its own next round once each pairs its own: its hold and its button", async () => {
    // Open's round 1 is settled; Under 1000 is still playing, its next round held.
    const settledOpen: Tonight = {
      ...sectionsNight,
      rounds: [{ ...sectionsNight.rounds[0]!, boards: sectionsNight.rounds[0]!.boards.map((b) => (b.section === 1 ? { ...b, result: b.result ?? "1-0", status: "final" as const } : b)) }],
      sections: [
        { number: 1, label: "Open", nextRoundHeld: false },
        { number: 2, label: "Under 1000", nextRoundHeld: true },
      ],
    };
    const own = (number: number, label: string, canPair: boolean) => ({
      number,
      label,
      players: [],
      nextBye: null,
      roundsPaired: 1,
      nextRound: 2,
      canPair,
      blockers: canPair ? [] : [{ kind: "disputed" as const, boards: [3] }],
    });
    const base = fakes({
      details: settledOpen,
      nightStatus: status({
        canPair: false,
        roundsPaired: 1,
        nextRound: null,
        checkedIn: 9,
        blockers: [{ kind: "paired-by-section" }],
        sections: [own(1, "Open", true), own(2, "Under 1000", false)],
      }),
    });
    const made = { ...base, organize: { ...base.organize, holdNextRound: vi.fn(() => Promise.resolve()) } };
    await show(made);
    const open = screen.getAllByRole("region", { name: "Open" }).find((region) => region.classList.contains("organize-section"))!;
    // Over and not paired yet: the plain button pairs it, and there is no count to wait for.
    expect(within(open).queryByRole("button", { name: /^Hold/ })).toBeNull();
    fireEvent.click(within(open).getByRole("button", { name: "Pair Open round 2" }));
    await waitFor(() => expect(made.functions.pairRound).toHaveBeenCalledWith("e2", 2, { section: 1 }));
    const under = screen.getAllByRole("region", { name: "Under 1000" }).find((region) => region.classList.contains("organize-section"))!;
    expect(within(under).getByText("Held: round 2 waits for you to pair it.")).toBeInTheDocument();
    expect(within(under).getByText("Board 3 has a disputed result.")).toBeInTheDocument();
    fireEvent.click(within(under).getByRole("button", { name: "Pair it by itself" }));
    await waitFor(() => expect(made.organize.holdNextRound).toHaveBeenCalledWith("e2", false, 2));
    // Round 1 is both sections': once a game of either has a result it stays.
    expect(within(under).queryByRole("button", { name: "Undo the pairing, for a late arrival" })).toBeNull();
  });

  it("keeps one list on a night of one section", async () => {
    await show(fakes({ details: duringRound1, nightStatus: status({ canPair: false, roundsPaired: 1, nextRound: 2, checkedIn: 9 }) }));
    const results = screen.getByRole("region", { name: "Results, round 1" });
    expect(within(results).queryByRole("region")).toBeNull();
  });
});

describe("a night of a league the organizer doesn't run", () => {
  function showWith(runs: string[]) {
    const made = fakes({ nights: [{ ...night("draft"), leagueId: "kids" }] });
    const leagues = { loadLeaguesIRun: vi.fn(() => Promise.resolve(runs)) } as unknown as LeagueStore;
    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={["/organize/nights/e2"]}>
          <Routes>
            <Route
              path="/organize/nights/:id"
              element={<OrganizeNightRoute organize={made.organize} events={made.events} functions={made.functions} leagues={leagues} now={readClock} />}
            />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    return made;
  }

  it("shows the night with nothing to tap, and a way to see it as players do", async () => {
    showWith(["club"]);
    expect(await screen.findByRole("heading", { name: "Swiss night 2" })).toBeInTheDocument();
    expect(screen.getByText(/You aren't listed as running this league/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open it" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Change it" })).toBeNull();
    expect(screen.getByRole("link", { name: "See the meetup" })).toHaveAttribute("href", "/nights/e2");
  });

  it("is run as before by an organizer listed for its league", async () => {
    showWith(["kids"]);
    expect(await screen.findByRole("button", { name: "Open it" })).toBeInTheDocument();
  });
});
