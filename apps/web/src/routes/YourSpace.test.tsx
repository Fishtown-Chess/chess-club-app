// The home screen on a night with a limit: "Join the waitlist", "You're 2nd on the
// waitlist", "You're in", and what changes at the start. Through Tonight, as the player sees it.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue } from "../auth/auth";
import type { Attendee, BoardPlayer, EventStore, Night, Tonight as TonightData } from "../events/events";
import { NightFullError, type Spaces } from "../events/spaces";
import { Tonight } from "./Tonight";

const ME = "u-ellie";
const auth: AuthValue = {
  state: { status: "signed-in", session: { user: { id: ME, email: "ellie.park@example.com" }, profile: { displayName: "Ellie Park", confirmed: true }, roles: ["player"] } },
  refresh: () => Promise.resolve(),
  signOut: () => Promise.resolve(),
};

// Check-in 6:00 to 7:00 PM in Rookwood; the night starts at 7:00 PM, when spaces are released.
const night: Night = {
  id: "n1",
  name: "Swiss night 2",
  status: "open",
  format: "swiss",
  startsAt: "2026-11-20T00:00:00Z",
  checkinOpensAt: "2026-11-19T23:00:00Z",
  checkinClosesAt: "2026-11-20T00:00:00Z",
  location: "The back room",
  rounds: 5,
  timeControl: { minutes: 10, increment: 0 },
  spaces: 2,
};
const BEFORE = new Date("2026-11-19T20:00:00Z");
const DURING = new Date("2026-11-19T23:30:00Z");

const person = (userId: string, displayName: string, signedUp: boolean, checkedIn = false, movedIn = false): Attendee => ({
  userId,
  displayName,
  rating: null,
  signedUp,
  checkedIn,
  ...(movedIn ? { movedIn } : {}),
});
const waiting = (userId: string, displayName: string): BoardPlayer => ({ userId, displayName, rating: null });
const ana = person("u-ana", "Ana Silva", true);
const ben = person("u-ben", "Ben Okafor", true);
const cara = waiting("u-cara", "Cara Lee");

function nightWith(attendees: Attendee[], spaces: Partial<Spaces>, at: Night = night): TonightData {
  return {
    night: at,
    attendees,
    rounds: [],
    final: null,
    spaces: { limit: 2, taken: attendees.filter((p) => p.signedUp || p.checkedIn).length, releasesAt: at.startsAt, released: false, waiting: [], ...spaces },
  };
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

async function show(first: TonightData, at: Date) {
  const state = { tonight: first };
  const write = vi.fn<(eventId: string, userId: string) => Promise<void>>(() => Promise.resolve());
  const store = {
    loadTonight: vi.fn(() => Promise.resolve(state.tonight)),
    loadPastNights: () => Promise.resolve([]),
    loadNight: () => Promise.resolve(null),
    loadSeasons: () => Promise.resolve([]),
    loadSeason: () => Promise.resolve(null),
    signUp: vi.fn(write),
    withdraw: vi.fn(write),
    checkIn: vi.fn(write),
    undoCheckIn: vi.fn(write),
    reportResult: () => Promise.resolve(),
    disputeResult: () => Promise.resolve(),
    claimNoShow: () => Promise.resolve(),
  } satisfies EventStore;
  render(
    <MemoryRouter>
      <AuthContext.Provider value={auth}>
        <Tonight events={store} now={() => at} />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  await settle();
  return { store, state };
}

const said = () => screen.getAllByRole("status").map((line) => line.textContent);
const buttons = () =>
  screen
    .queryAllByRole("button")
    .map((b) => b.textContent)
    // Not what a player does about the night: looking again, and the row that opens who's coming.
    .filter((name) => name !== "Look again" && !name?.startsWith("Who's coming"));

describe("a night with a limit, before check-in opens", () => {
  it("lets a player take a space while there is one, and says how many are left", async () => {
    const { store } = await show(nightWith([ana], {}), BEFORE);
    // Not being on the list is said first; when check-in opens and the spaces under it.
    expect(said()).toContain("You're not on the list for this meetup yet. Are you coming?");
    expect(screen.getByText("Check-in opens at 6:00 PM. 1 of 2 spaces left.")).toBeInTheDocument();
    // The card's button, its quiet "Can't make it", and the second way in from the Coming list.
    expect(buttons()).toEqual(["Count me in", "Can't make it", "Count me in"]);
    fireEvent.click(screen.getByRole("button", { name: "Count me in" }));
    await settle();
    expect(store.signUp).toHaveBeenCalledWith("n1", ME);
  });

  it("offers the waitlist once the night is full, by the same write", async () => {
    const { store } = await show(nightWith([ana, ben], {}), BEFORE);
    expect(said()).toContain("The meetup is full. Join the waitlist, and if a space opens up, it's yours.");
    const join = screen.getByRole("button", { name: "Join the waitlist" });
    // The one thing to do now: the screen's primary button.
    expect(join).toHaveClass("button-primary");
    fireEvent.click(join);
    await settle();
    expect(store.signUp).toHaveBeenCalledWith("n1", ME);
  });

  it("says a waiting player's place, and takes them off with one tap", async () => {
    const { store } = await show(nightWith([ana, ben], { waiting: [cara, waiting(ME, "Ellie Park")] }), BEFORE);
    expect(said()).toContain("You're 2nd on the waitlist.");
    expect(screen.getByText(/you move up/)).toBeInTheDocument();
    expect(buttons()).toEqual(["Take me off the waitlist"]);
    fireEvent.click(screen.getByRole("button", { name: "Take me off the waitlist" }));
    await settle();
    expect(store.withdraw).toHaveBeenCalledWith("n1", ME);
    // Who is waiting, in order, under who is coming.
    expect(within(screen.getByRole("region", { name: "Waiting" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Cara Lee",
      "Ellie Park (you)",
    ]);
    expect(within(screen.getByRole("region", { name: "Coming" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Ana Silva",
      "Ben Okafor",
    ]);
  });

  it("says \"You're in\" to a player the waitlist moved into a space", async () => {
    await show(nightWith([ana, person(ME, "Ellie Park", true, false, true)], {}), BEFORE);
    expect(said()).toContain("You're in: a space opened up, and it's yours. Check-in opens at 6:00 PM.");
    // News, so it is in sight at reading size, with when check-in opens small beside it.
    expect(document.querySelector(".on-list-row .on-list-news")).toHaveTextContent(/^You're in: a space opened up, and it's yours\.$/);
    expect(buttons()).toEqual(["Can't make it"]);
  });

  it("says nothing new to a player who had a space all along", async () => {
    await show(nightWith([ana, person(ME, "Ellie Park", true)], {}), BEFORE);
    expect(said()).toContain("You're on the list. Check-in opens at 6:00 PM.");
  });
});

describe("a night with a limit, while check-in is open", () => {
  it("asks a player with a space to check in by the start, to keep it", async () => {
    await show(nightWith([ana, person(ME, "Ellie Park", true, false, true)], {}), DURING);
    expect(said()).toContain("You're in: a space opened up, and it's yours. Check in by 7:00 PM to keep your space.");
    expect(buttons()).toEqual(["Check in", "Can't make it"]);
  });

  it("gives a waiting player no check-in: the space isn't theirs yet", async () => {
    await show(nightWith([ana, ben], { waiting: [waiting(ME, "Ellie Park")] }), DURING);
    expect(said()).toContain("You're 1st on the waitlist.");
    expect(buttons()).toEqual(["Take me off the waitlist"]);
  });

  it("says where they stand when the database refuses a check-in on a full night", async () => {
    const { store } = await show(nightWith([ana, person(ME, "Ellie Park", true)], {}), DURING);
    vi.mocked(store.checkIn).mockRejectedValueOnce(new NightFullError());
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("The meetup is full, so that space isn't yours yet. Find an organizer");
    expect(screen.queryByText(/Check your connection/)).toBeNull();
  });
});

describe("a night with a limit, from its start", () => {
  // Check-in kept open until 7:30 PM, half an hour past the start.
  const late: Night = { ...night, checkinClosesAt: "2026-11-20T00:30:00Z" };
  const AT_715 = new Date("2026-11-20T00:15:00Z");

  it("lets a waiting player who is there check in while a space is free", async () => {
    const { store } = await show(nightWith([person("u-ana", "Ana Silva", true, true)], { taken: 1, released: true, waiting: [cara, waiting(ME, "Ellie Park")] }, late), AT_715);
    expect(said()).toContain("You're 2nd on the waitlist. Spaces nobody claimed by 7:00 PM are open now. If you're here, check in.");
    expect(buttons()).toEqual(["Check in", "Take me off the waitlist"]);
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));
    await settle();
    expect(store.checkIn).toHaveBeenCalledWith("n1", ME);
  });

  it("tells someone who had a space and came late to a full room to find an organizer", async () => {
    const full = nightWith([person("u-ana", "Ana Silva", true, true), person("u-ben", "Ben Okafor", false, true), person(ME, "Ellie Park", true)], { taken: 2, released: true }, late);
    await show(full, AT_715);
    expect(said()).toContain("Spaces were held until 7:00 PM, and the room is full now. Find an organizer: they decide who else gets in.");
    expect(buttons()).toEqual([]);
  });

  // Someone off the waitlist after the start was told only to find an organizer.
  it("says the night is full first to someone with no space and not waiting, then to find an organizer", async () => {
    const full = nightWith([person("u-ana", "Ana Silva", true, true), person("u-ben", "Ben Okafor", false, true)], { taken: 2, released: true }, late);
    await show(full, AT_715);
    expect(said()).toContain("The meetup is full. Find an organizer: they decide who else gets in.");
  });

  // A waiting player in the room no longer needs an organizer once the spaces
  // are released, though check-in closed at the start as the night form has it.
  it("lets a waiting player check in once check-in has closed, while a space is free", async () => {
    const { store } = await show(nightWith([], { taken: 0, released: true, waiting: [waiting(ME, "Ellie Park")] }), new Date("2026-11-20T00:15:00Z"));
    expect(said()).toContain("You're 1st on the waitlist. Spaces nobody claimed by 7:00 PM are open now. If you're here, check in.");
    expect(buttons()).toEqual(["Check in", "Take me off the waitlist"]);
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));
    await settle();
    expect(store.checkIn).toHaveBeenCalledWith("n1", ME);
  });

  it("offers a waiting player no check-in while the room is full, says why, and that it comes back", async () => {
    const full = nightWith([person("u-ana", "Ana Silva", true, true), person("u-ben", "Ben Okafor", false, true)], {
      taken: 2,
      released: true,
      waiting: [waiting(ME, "Ellie Park")],
    });
    await show(full, new Date("2026-11-20T00:15:00Z"));
    expect(said()).toContain(
      "You're 1st on the waitlist. The room is full now, so there's no space to check in to. If one opens up, you can check in here. Or find an organizer: they decide who else gets in.",
    );
    expect(buttons()).toEqual(["Take me off the waitlist"]);
  });

  it("offers the button again when a space opens up", async () => {
    const full = nightWith([person("u-ana", "Ana Silva", true, true), person("u-ben", "Ben Okafor", false, true)], {
      taken: 2,
      released: true,
      waiting: [waiting(ME, "Ellie Park")],
    });
    const { state } = await show(full, new Date("2026-11-20T00:15:00Z"));
    expect(buttons()).toEqual(["Take me off the waitlist"]);
    // Ben leaves, and the screen looks again.
    state.tonight = nightWith([person("u-ana", "Ana Silva", true, true)], { taken: 1, released: true, waiting: [waiting(ME, "Ellie Park")] });
    fireEvent.click(screen.getByRole("button", { name: "Look again" }));
    await settle();
    expect(buttons()).toEqual(["Check in", "Take me off the waitlist"]);
  });

  it("still sends a player who had a space and came after the release to an organizer once check-in has closed", async () => {
    await show(nightWith([person(ME, "Ellie Park", true)], { taken: 0, released: true }), new Date("2026-11-20T00:15:00Z"));
    expect(said()).toContain("Spaces nobody claimed by 7:00 PM are open now. Check-in has closed: find an organizer and they'll add you.");
    expect(buttons()).not.toContain("Check in");
  });

  it("and someone with no sign-up too", async () => {
    await show(nightWith([], { taken: 0, released: true }), new Date("2026-11-20T00:15:00Z"));
    expect(said()).toContain("Spaces nobody claimed by 7:00 PM are open now. Check-in has closed: find an organizer and they'll add you.");
    expect(buttons()).not.toContain("Check in");
  });

  it("offers a waiting player nothing once the night is closed", async () => {
    const closed = nightWith([], { taken: 0, released: true, waiting: [waiting(ME, "Ellie Park")] }, { ...night, status: "closed" });
    await show(closed, new Date("2026-11-20T00:15:00Z"));
    expect(buttons()).not.toContain("Check in");
  });
});

// The release is the start plus the night's grace: the screen names the time
// night_spaces() answered, not the night's start. From the start until the release a player with a
// space checks themselves in though check-in has closed, and nobody else does.
describe("a night that holds its spaces for five minutes after its 7:00 PM start", () => {
  const held = { releasesAt: "2026-11-20T00:05:00Z" };
  const AT_702 = new Date("2026-11-20T00:02:00Z");
  const AT_715 = new Date("2026-11-20T00:15:00Z");

  it("asks a player with a space to check in by 7:05 PM, to keep it", async () => {
    await show(nightWith([ana, person(ME, "Ellie Park", true)], held), DURING);
    expect(said()).toContain("Check in by 7:05 PM to keep your space.");
    expect(buttons()).toEqual(["Check in", "Can't make it"]);
  });

  it("tells a waiting player that unclaimed spaces go to the room at 7:05 PM", async () => {
    await show(nightWith([ana, ben], { ...held, waiting: [waiting(ME, "Ellie Park")] }), DURING);
    expect(said()).toContain("You're 1st on the waitlist.");
    expect(screen.getByText("If someone with a space can't make it, you move up. Spaces nobody has claimed by 7:05 PM go to whoever is here.")).toBeInTheDocument();
  });

  it("lets a player with a space check themselves in at 7:02 PM, though check-in closed at the start, and says until when", async () => {
    const { store } = await show(nightWith([ana, person(ME, "Ellie Park", true)], held), AT_702);
    expect(said()).toContain("Your space is held until 7:05 PM. Check in when you're here.");
    // Not sent to an organizer, and not the line for someone who has lost their space.
    expect(said().join(" ")).not.toContain("Check-in has closed");
    expect(said().join(" ")).not.toContain("the room is full now");
    expect(buttons()).toEqual(["Check in", "Can't make it"]);
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));
    await settle();
    expect(store.checkIn).toHaveBeenCalledWith("n1", ME);
  });

  it("says the same to one who waited for their space", async () => {
    await show(nightWith([ana, person(ME, "Ellie Park", true, false, true)], held), AT_702);
    expect(said()).toContain("You're in: a space opened up, and it's yours. Your space is held until 7:05 PM. Check in when you're here.");
  });

  it("says where they stand when the database refuses that check-in: the grace ended as they tapped, and the room is full", async () => {
    const { store } = await show(nightWith([ana, person(ME, "Ellie Park", true)], held), AT_702);
    vi.mocked(store.checkIn).mockRejectedValueOnce(new NightFullError());
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("The meetup is full, so that space isn't yours yet. Find an organizer");
  });

  it("sends a player with a space to an organizer when check-in closed before the start: the grace has not begun", async () => {
    // Check-in closed at 6:45 PM; it is 6:50 PM, ten minutes before the start.
    const early: Night = { ...night, checkinClosesAt: "2026-11-19T23:45:00Z" };
    await show(nightWith([ana, person(ME, "Ellie Park", true)], held, early), new Date("2026-11-19T23:50:00Z"));
    expect(said()).toContain("Check-in has closed. Find an organizer and they'll add you.");
    expect(buttons()).toEqual(["Can't make it"]);
  });

  it("offers no check-in at 7:02 PM on a night with no grace: its spaces were released at the start", async () => {
    // Read before the start, and not looked at since: the clock is past the release all the same.
    await show(nightWith([ana, person(ME, "Ellie Park", true)], { releasesAt: night.startsAt }), AT_702);
    expect(said()).toContain("Check-in has closed. Find an organizer and they'll add you.");
    expect(buttons()).toEqual(["Can't make it"]);
  });

  it("keeps a waiting player waiting at 7:02 PM, with no check-in", async () => {
    await show(nightWith([ana, ben], { ...held, waiting: [waiting(ME, "Ellie Park")] }), AT_702);
    expect(said()).toContain("You're 1st on the waitlist.");
    expect(buttons()).toEqual(["Take me off the waitlist"]);
  });

  it("says spaces were held until 7:05 PM once the room is full after it", async () => {
    const full = nightWith(
      [person("u-ana", "Ana Silva", true, true), person("u-ben", "Ben Okafor", false, true), person(ME, "Ellie Park", true)],
      { ...held, taken: 2, released: true },
    );
    await show(full, AT_715);
    expect(said()).toContain("Spaces were held until 7:05 PM, and the room is full now. Find an organizer: they decide who else gets in.");
  });
});

// A player who left with "I'm leaving" was told, from the next round on, that spaces
// were held until the start and the room is full now: the line for someone who held a space and
// never came. They left after a round, and that is what they are told.
describe("a night with a limit, for a player who left", () => {
  const late: Night = { ...night, checkinClosesAt: "2026-11-20T00:30:00Z" };
  const AT_715 = new Date("2026-11-20T00:15:00Z");
  const dee = { userId: "u-dee", displayName: "Dee Marsh", rating: null };
  const game = (n: number, white: BoardPlayer, black: BoardPlayer, result: "1-0" | null) => ({
    board: n,
    gameId: `g-${n}-${white.userId}`,
    white,
    black,
    result,
    status: result === null ? ("pending" as const) : ("final" as const),
    reportedBy: null,
    noShowClaim: null,
    disputedAs: null,
    ratingChange: null,
  });
  const ellie = { userId: ME, displayName: "Ellie Park", rating: null };
  const anaOnBoard = { userId: "u-ana", displayName: "Ana Silva", rating: null };
  const benOnBoard = { userId: "u-ben", displayName: "Ben Okafor", rating: null };
  // Round 1: Ellie played Ana, and left. Round 2 is paired without her, and the room is full.
  const leftAfterRound1 = (spaces: Partial<Spaces>, at: Night = late): TonightData => ({
    ...nightWith(
      [person("u-ana", "Ana Silva", true, true), person("u-ben", "Ben Okafor", true, true), { ...person(ME, "Ellie Park", true), leftAfterRound: 1 }],
      { taken: 2, released: true, ...spaces },
      at,
    ),
    rounds: [
      { number: 1, boards: [game(1, ellie, anaOnBoard, "1-0"), game(2, benOnBoard, dee, "1-0")] },
      { number: 2, boards: [game(1, anaOnBoard, benOnBoard, null)] },
    ],
  });

  it("says they left after the round, not that spaces were held and the room is full", async () => {
    await show(leftAfterRound1({}), AT_715);
    expect(said()).toContain("You left after round 1. Your games count. The room is full now: find an organizer if you're back.");
    expect(screen.queryByText(/Spaces were held/)).toBeNull();
    // The room is full: checking themselves back in would be refused, so it isn't offered.
    expect(buttons()).toEqual([]);
  });

  it("offers I'm back in while a space is free, as on a night with no limit", async () => {
    await show(leftAfterRound1({ limit: 3 }), AT_715);
    expect(said()).toContain('You left after round 1. Your games count. Back? Tap "I\'m back in" and you\'re paired from the next round.');
    expect(buttons()).toEqual(["I'm back in"]);
  });

  it("still offers I'm back in once check-in has closed, while the night is open", async () => {
    await show(leftAfterRound1({ limit: 3 }, night), AT_715);
    expect(said()).toContain('You left after round 1. Your games count. Back? Tap "I\'m back in" and you\'re paired from the next round.');
    expect(buttons()).toEqual(["I'm back in"]);
  });
});

describe("a night with no limit", () => {
  it("is as it was: no waitlist, no count of spaces", async () => {
    const plain: TonightData = { night: { ...night, spaces: null }, attendees: [ana], rounds: [], final: null };
    await show(plain, BEFORE);
    expect(said()).toContain("You're not on the list for this meetup yet. Are you coming?");
    expect(screen.getByText("Check-in opens at 6:00 PM.")).toBeInTheDocument();
    // The card's button, its quiet "Can't make it", and the second way in from the Coming list.
    expect(buttons()).toEqual(["Count me in", "Can't make it", "Count me in"]);
    expect(screen.queryByRole("region", { name: "Waiting" })).toBeNull();
  });
});

describe("the card before check-in opens, on a night with a limit", () => {
  const card = () => document.querySelector(".list-card")!;
  const label = () => card().querySelector(".list-card-label")!.textContent;
  const fromTheList = () => within(screen.getByRole("region", { name: "Coming" })).queryByRole("button");

  it("is the red card, in words, for a player not on the list while there is room", async () => {
    await show(nightWith([ana], {}), BEFORE);
    expect(card()).toHaveClass("not-on-list");
    expect(label()).toBe("Not on the list yet");
    expect(fromTheList()).toHaveAccessibleName("Count me in from the list");
  });

  it("is the red card on a full night too, and asks for what is true: joining the waitlist", async () => {
    const { store } = await show(nightWith([ana, ben], {}), BEFORE);
    expect(card()).toHaveClass("not-on-list");
    expect(label()).toBe("Not on the list yet");
    expect(within(card() as HTMLElement).getByRole("status")).toHaveTextContent("The meetup is full. Join the waitlist");
    // The second way in says the same, and makes the same write.
    expect(fromTheList()).toHaveTextContent("Join the waitlist");
    expect(fromTheList()).toHaveAccessibleName("Join the waitlist from the list");
    fireEvent.click(fromTheList()!);
    await settle();
    expect(store.signUp).toHaveBeenCalledExactlyOnceWith("n1", ME);
  });

  // A member who isn't coming says so from the red card, with room or without, and
  // the card turns quiet; the database keeps the "no" with no sign-up to take away.
  it.each([
    ["while there is room", [ana], "Count me in", "Changed your mind?"],
    ["on a full meetup", [ana, ben], "Join the waitlist", "Changed your mind? The meetup is full now, so you'd join the waitlist."],
  ] as const)("lets a player who never said anything say they can't make it %s", async (_, attendees, ask, after) => {
    const { store, state } = await show(nightWith([...attendees], {}), BEFORE);
    expect(within(card() as HTMLElement).getAllByRole("button").map((b) => b.textContent)).toEqual([ask, "Can't make it"]);
    const no = within(card() as HTMLElement).getByRole("button", { name: "Can't make it" });
    expect(no).not.toHaveClass("button-primary");
    fireEvent.click(no);
    state.tonight = { ...nightWith([...attendees], {}), notComing: true };
    await settle();
    expect(store.withdraw).toHaveBeenCalledExactlyOnceWith("n1", ME);
    expect(card()).toHaveClass("on-list");
    expect(label()).toBe("Not coming");
    expect(within(card() as HTMLElement).getByRole("status")).toHaveTextContent("You said you can't make it.");
    expect(card()).toHaveTextContent(after);
    expect(fromTheList()).toBeNull();
  });

  // The button goes with the card it was on, and the keyboard dropped to the top.
  it("puts the keyboard on the new card's line after \"Join the waitlist\" and \"Take me off the waitlist\"", async () => {
    const { state } = await show(nightWith([ana, ben], {}), BEFORE);
    const join = within(card() as HTMLElement).getByRole("button", { name: "Join the waitlist" });
    join.focus();
    fireEvent.click(join);
    state.tonight = nightWith([ana, ben], { waiting: [waiting(ME, "Ellie Park")] });
    await settle();
    expect(screen.getByText("You're 1st on the waitlist.")).toHaveFocus();
    const off = screen.getByRole("button", { name: "Take me off the waitlist" });
    off.focus();
    fireEvent.click(off);
    state.tonight = { ...nightWith([ana, ben], {}), notComing: true };
    await settle();
    expect(screen.getByText("You took yourself off the waitlist.")).toHaveFocus();
  });

  it("is quiet for a player on the waitlist, who is never told they're not on the list", async () => {
    await show(nightWith([ana, ben], { waiting: [cara, waiting(ME, "Ellie Park")] }), BEFORE);
    expect(card()).toHaveClass("on-list");
    expect(card()).not.toHaveClass("not-on-list");
    expect(label()).toBe("On the waitlist");
    expect(screen.queryByText(/not on the list/i)).toBeNull();
    expect(fromTheList()).toBeNull();
    // Taking yourself off is not the next move: it is a quiet button.
    expect(screen.getByRole("button", { name: "Take me off the waitlist" })).not.toHaveClass("button-primary");
  });

  it("is quiet, with a tick, for a player with a space", async () => {
    await show(nightWith([ana, person(ME, "Ellie Park", true, false, true)], {}), BEFORE);
    expect(card()).toHaveClass("on-list");
    expect(card().textContent).toContain("✓ On the list");
    expect(fromTheList()).toBeNull();
  });

  // The steps say the account is done and the card asks, once each.
  it("says the account is set up once straight after a first save, in the steps, on a full night as on any", async () => {
    const store = {
      loadTonight: () => Promise.resolve(nightWith([ana, ben], {})),
      loadPastNights: () => Promise.resolve([]),
      loadNight: () => Promise.resolve(null),
      loadSeasons: () => Promise.resolve([]),
      loadSeason: () => Promise.resolve(null),
      signUp: () => Promise.resolve(),
      withdraw: () => Promise.resolve(),
      checkIn: () => Promise.resolve(),
      undoCheckIn: () => Promise.resolve(),
      reportResult: () => Promise.resolve(),
      disputeResult: () => Promise.resolve(),
      claimNoShow: () => Promise.resolve(),
    } satisfies EventStore;
    render(
      <MemoryRouter initialEntries={[{ pathname: "/", state: { justSetUp: true } }]}>
        <AuthContext.Provider value={auth}>
          <Tonight events={store} now={() => BEFORE} />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await settle();
    expect(screen.getByRole("list", { name: "Your first steps" })).toHaveTextContent("Account, done");
    expect(screen.queryByText(/Your account is set up/)).toBeNull();
    expect(within(card() as HTMLElement).getByRole("status")).toHaveTextContent("The meetup is full. Join the waitlist");
    expect(fromTheList()).toBeNull();
  });

  it("is quiet for a player who said they can't make it, and offers the space back while there is room", async () => {
    const { store } = await show({ ...nightWith([ana], {}), notComing: true }, BEFORE);
    expect(card()).toHaveClass("on-list");
    expect(card()).not.toHaveClass("not-on-list");
    expect(label()).toBe("Not coming");
    expect(within(card() as HTMLElement).getByRole("status")).toHaveTextContent("You said you can't make it.");
    expect(screen.queryByText(/not on the list/i)).toBeNull();
    expect(fromTheList()).toBeNull();
    expect(buttons()).toEqual(["Count me in"]);
    expect(screen.getByRole("button", { name: "Count me in" })).not.toHaveClass("button-primary");
    fireEvent.click(screen.getByRole("button", { name: "Count me in" }));
    await settle();
    expect(store.signUp).toHaveBeenCalledExactlyOnceWith("n1", ME);
  });

  it("offers the waitlist to a player who said no to a night that has filled up since", async () => {
    await show({ ...nightWith([ana, ben], { waiting: [cara] }), notComing: true }, BEFORE);
    expect(label()).toBe("Not coming");
    expect(card()).toHaveTextContent("Changed your mind? The meetup is full now, so you'd join the waitlist.");
    expect(within(card() as HTMLElement).getAllByRole("button").map((b) => b.textContent)).toEqual(["Join the waitlist"]);
    expect(fromTheList()).toBeNull();
  });

  it("takes a player who said no off the waitlist with \"Take me off the waitlist\", and says so after", async () => {
    const { store, state } = await show(nightWith([ana, ben], { waiting: [cara, waiting(ME, "Ellie Park")] }), BEFORE);
    fireEvent.click(screen.getByRole("button", { name: "Take me off the waitlist" }));
    state.tonight = { ...nightWith([ana, ben], { waiting: [cara] }), notComing: true };
    await settle();
    expect(store.withdraw).toHaveBeenCalledExactlyOnceWith("n1", ME);
    expect(label()).toBe("Not coming");
    // What they did, not words they never said.
    expect(within(card() as HTMLElement).getByRole("status")).toHaveTextContent("You took yourself off the waitlist.");
    expect(screen.queryByText("You said you can't make it.")).toBeNull();
    // Changing their mind again takes the words with it: a "Can't make it" from a space later is a "no" again.
    fireEvent.click(within(card() as HTMLElement).getByRole("button", { name: "Join the waitlist" }));
    state.tonight = nightWith([ana, ben], { waiting: [cara, waiting(ME, "Ellie Park")] });
    await settle();
    expect(label()).toBe("On the waitlist");
  });

  it("says \"You said you can't make it\" for a no from a space, and on a later visit, which can't tell the two apart", async () => {
    const { state } = await show(nightWith([ana, person(ME, "Ellie Park", true)], {}), BEFORE);
    fireEvent.click(screen.getByRole("button", { name: "Can't make it" }));
    state.tonight = { ...nightWith([ana], {}), notComing: true };
    await settle();
    expect(within(card() as HTMLElement).getByRole("status")).toHaveTextContent("You said you can't make it.");
  });
});
