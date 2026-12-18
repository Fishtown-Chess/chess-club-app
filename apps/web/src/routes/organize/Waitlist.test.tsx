// The organizer's night page on a night with a limit: "14 of 16 spaces taken · 3 waiting",
// the waitlist in order, "Move up" asking first in the sheet, and checking in over the limit.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { AuthContext, type AuthValue } from "../../auth/auth";
import type { Attendee, BoardPlayer, EventStore, Tonight } from "../../events/events";
import type { Spaces } from "../../events/spaces";
import type { ClubFunctions, NightStatus } from "../../functions/functions";
import { StaleError, type OrganizerNight, type OrganizerStore } from "../../organize/organize";
import type { Settled } from "../../organize/settled";
import { OrganizeNightRoute } from "./OrganizeNight";

const auth: AuthValue = {
  state: { status: "signed-in", session: { user: { id: "u-olu", email: "olu@example.com" }, profile: { displayName: "Olu Adeyemi", confirmed: true }, roles: ["organizer"] } },
  refresh: () => Promise.resolve(),
  signOut: () => Promise.resolve(),
};
// Half an hour before the 7:00 PM start, with check-in open.
const NOW = new Date("2026-11-20T23:30:00Z");

const night: OrganizerNight = {
  id: "e2",
  name: "Swiss night 2",
  status: "open",
  format: "swiss",
  startsAt: "2026-11-21T00:00:00Z",
  checkinOpensAt: "2026-11-20T23:00:00Z",
  checkinClosesAt: "2026-11-21T00:00:00Z",
  location: "The back room",
  rounds: 5,
  timeControl: { minutes: 10, increment: 0 },
  spaces: 2,
  seasonId: "winter",
};

const player = (userId: string, displayName: string): BoardPlayer => ({ userId, displayName, rating: null });
const attendee = (who: BoardPlayer, signedUp: boolean, checkedIn: boolean): Attendee => ({ ...who, signedUp, checkedIn });
const ana = player("u-ana", "Ana Silva");
const ben = player("u-ben", "Ben Okafor");
const cara = player("u-cara", "Cara Lee");
const dev = player("u-dev", "Dev Shah");
const eve = player("u-eve", "Eve Moss");

function tonight(spaces: Partial<Spaces>, attendees: Attendee[] = [attendee(ana, true, true), attendee(ben, true, false)]): Tonight {
  return {
    night,
    attendees,
    rounds: [],
    final: null,
    spaces: { limit: 2, taken: 2, releasesAt: night.startsAt, released: false, waiting: [cara, dev, eve], ...spaces },
  };
}

const status: NightStatus = {
  eventId: "e2",
  name: "Swiss night 2",
  status: "open",
  format: "swiss",
  rounds: 5,
  roundsPaired: 0,
  nextRound: 1,
  checkedIn: 1,
  canPair: false,
  blockers: [{ kind: "too-few-players", checkedIn: 1 }],
  nextBye: null,
};

function fakes(first: Tonight, moveUp: OrganizerStore["moveUp"] | null = vi.fn(() => Promise.resolve({ overTheLimit: true, waitingAhead: 1 }))) {
  // The night as the database has it, which a check-in changes, as the real one would.
  let details = first;
  const organize = {
    loadNights: vi.fn(() => Promise.resolve([night])),
    loadNight: vi.fn(() => Promise.resolve(night)),
    createNight: vi.fn(() => Promise.resolve("e9")),
    updateNight: vi.fn(() => Promise.resolve()),
    setNightStatus: vi.fn(() => Promise.resolve()),
    createSeason: vi.fn(() => Promise.resolve("s9")),
    updateSeason: vi.fn(() => Promise.resolve()),
    findMembers: vi.fn(() => Promise.resolve([])),
    setResult: vi.fn(() => Promise.resolve()),
    reopenGame: vi.fn(() => Promise.resolve()),
    restoreReport: vi.fn(() => Promise.resolve()),
    settleClaim: vi.fn(() => Promise.resolve()),
    settleDispute: vi.fn(() => Promise.resolve()),
    deleteDraft: vi.fn(() => Promise.resolve()),
    loadSettled: vi.fn(() => Promise.resolve(new Map<string, Settled>())),
    ...(moveUp ? { moveUp } : {}),
  } satisfies OrganizerStore;
  const nothing = () => Promise.resolve();
  const events = {
    loadTonight: () => Promise.resolve(null),
    loadPastNights: () => Promise.resolve([]),
    loadNight: vi.fn(() => Promise.resolve(details)),
    loadSeasons: () => Promise.resolve([]),
    loadSeason: () => Promise.resolve(null),
    signUp: nothing,
    withdraw: nothing,
    checkIn: vi.fn((_eventId: string, userId: string) => {
      const waiting = details.spaces?.waiting.find((person) => person.userId === userId);
      details = {
        ...details,
        attendees: [
          ...details.attendees.filter((person) => person.userId !== userId),
          { ...(waiting ?? details.attendees.find((person) => person.userId === userId)!), signedUp: true, checkedIn: true },
        ],
        ...(details.spaces ? { spaces: { ...details.spaces, waiting: details.spaces.waiting.filter((person) => person.userId !== userId) } } : {}),
      };
      return Promise.resolve();
    }),
    undoCheckIn: vi.fn(nothing),
    reportResult: nothing,
    disputeResult: nothing,
    claimNoShow: nothing,
  } satisfies EventStore;
  const functions = {
    nightStatus: vi.fn(() => Promise.resolve(status)),
    pairRound: vi.fn(() => Promise.reject(new Error("not used"))),
    unpairRound: vi.fn(() => Promise.reject(new Error("not used"))),
    closeNight: vi.fn(() => Promise.reject(new Error("not used"))),
    recomputeStandings: vi.fn(() => Promise.reject(new Error("not used"))),
  } satisfies ClubFunctions;
  return { organize, events, functions };
}

async function show(made: ReturnType<typeof fakes>, at = NOW) {
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={["/organize/nights/e2"]}>
        <Routes>
          <Route path="/organize/nights/:id" element={<OrganizeNightRoute organize={made.organize} events={made.events} functions={made.functions} now={() => at} />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
  await screen.findByRole("heading", { level: 1, name: "Swiss night 2" });
  return made;
}

/** The waitlist's rows, as they read. */
const waitlist = () => {
  const heading = screen.getByRole("heading", { name: /^Waiting · / });
  const list = heading.parentElement!.querySelector<HTMLElement>("ol.waitlist")!;
  return within(list).getAllByRole("listitem").map((item) => item.textContent);
};

describe("the organizer's night page on a night with a limit", () => {
  it("says how many spaces are taken and how many wait", async () => {
    await show(fakes(tonight({ limit: 16, taken: 14 })));
    expect(screen.getByText("14 of 16 spaces taken · 3 waiting")).toBeInTheDocument();
  });

  it("says nothing about spaces on a night with no limit", async () => {
    const plain: Tonight = { night: { ...night, spaces: null }, attendees: [attendee(ana, true, true)], rounds: [], final: null };
    await show(fakes(plain));
    expect(screen.queryByText(/spaces taken/)).toBeNull();
    expect(screen.queryByRole("heading", { name: /^Waiting/ })).toBeNull();
  });

  it("lists who waits in the order they joined, apart from who is coming, each with Move up", async () => {
    await show(fakes(tonight({})));
    expect(screen.getByRole("heading", { name: "Waiting · 3" })).toBeInTheDocument();
    expect(waitlist()).toEqual(["1st Cara LeeMove up", "2nd Dev ShahMove up", "3rd Eve MossMove up"]);
    expect(screen.getByRole("heading", { name: "Said they're coming · 1" })).toBeInTheDocument();
  });

  it("asks first, in the sheet, saying who is passed over and that it goes over the limit, then moves them up", async () => {
    const made = await show(fakes(tonight({})));
    const opener = screen.getByRole("button", { name: "Move up: Eve Moss" });
    opener.focus();
    fireEvent.click(opener);
    const sheet = screen.getByRole("alertdialog", { name: "Move Eve Moss up into a space?" });
    expect(within(sheet).getByText("All 2 spaces are taken, so this takes the meetup over its limit.")).toBeInTheDocument();
    expect(within(sheet).getByText("Cara Lee and Dev Shah have waited longer, and stay on the waitlist.")).toBeInTheDocument();
    expect(within(sheet).getByText("It goes in the audit log.")).toBeInTheDocument();
    expect(made.organize.moveUp).not.toHaveBeenCalled();
    fireEvent.click(within(sheet).getByRole("button", { name: "Move up" }));
    await waitFor(() => expect(made.organize.moveUp).toHaveBeenCalledWith("e2", "u-eve"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("puts the keyboard on the player's row among those coming once moved up, as the sheet's opener has gone", async () => {
    // The database moves her up: she holds a space, and is among those coming.
    const moved = tonight({ taken: 3, waiting: [cara, dev] }, [attendee(ana, true, true), attendee(ben, true, false), attendee(eve, true, false)]);
    const made = fakes(
      tonight({}),
      vi.fn(() => {
        made.events.loadNight.mockResolvedValue(moved);
        return Promise.resolve({ overTheLimit: true, waitingAhead: 2 });
      }),
    );
    await show(made);
    const opener = screen.getByRole("button", { name: "Move up: Eve Moss" });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Move up" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    const row = screen.getByText("Eve Moss", { exact: false }).closest("li")!;
    await waitFor(() => expect(document.activeElement).toBe(row));
    expect(row).toHaveTextContent(/^Eve MossCheck in$/);
  });

  it("names the one or two passed over, and moves nobody when Not now is tapped", async () => {
    const made = await show(fakes(tonight({})));
    fireEvent.click(screen.getByRole("button", { name: "Move up: Dev Shah" }));
    const sheet = screen.getByRole("alertdialog");
    expect(within(sheet).getByText("Cara Lee has waited longer, and stays on the waitlist.")).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(made.organize.moveUp).not.toHaveBeenCalled();
  });

  it("counts those passed over when there are three or more", async () => {
    const fay = player("u-fay", "Fay Ito");
    await show(fakes(tonight({ waiting: [cara, dev, eve, fay] })));
    fireEvent.click(screen.getByRole("button", { name: "Move up: Fay Ito" }));
    expect(within(screen.getByRole("alertdialog")).getByText("3 players have waited longer, and stay on the waitlist.")).toBeInTheDocument();
  });

  it("says the first in line goes ahead of nobody, and on a night with room, nothing about the limit", async () => {
    await show(fakes(tonight({ limit: 3, taken: 2, waiting: [cara] })));
    fireEvent.click(screen.getByRole("button", { name: "Move up: Cara Lee" }));
    const sheet = screen.getByRole("alertdialog");
    expect(within(sheet).queryByText(/over its limit/)).toBeNull();
    expect(within(sheet).queryByText(/waited longer/)).toBeNull();
  });

  it("says another phone got there first when the player no longer waits", async () => {
    await show(fakes(tonight({}), vi.fn(() => Promise.reject(new StaleError()))));
    fireEvent.click(screen.getByRole("button", { name: "Move up: Cara Lee" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Move up" }));
    expect(await screen.findByText(/That changed on another phone before this got there/)).toBeInTheDocument();
  });

  it("offers no Move up where the store has none", async () => {
    await show(fakes(tonight({}), null));
    expect(screen.queryByRole("button", { name: /^Move up/ })).toBeNull();
  });

  it("from the start, checks a waiting player in, which is how a space is taken then", async () => {
    const started = new Date("2026-11-21T00:10:00Z");
    const made = await show(fakes(tonight({ taken: 1, released: true }, [attendee(ana, true, true), attendee(ben, true, false)])), started);
    expect(screen.getByText(/Since 7:00 PM, a space is taken by checking in/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Move up/ })).toBeNull();
    const row = screen.getByText("Cara Lee", { exact: false }).closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: "Check in" }));
    await waitFor(() => expect(made.events.checkIn).toHaveBeenCalledWith("e2", "u-cara"));
    expect(await screen.findByText("Cara Lee checked in.")).toBeInTheDocument();
  });

  it("names the release, the start plus the night's grace, not the start", async () => {
    // The night starts at 7:00 PM and holds its spaces for five minutes.
    const held = { releasesAt: "2026-11-21T00:05:00Z" };
    await show(fakes(tonight(held)), new Date("2026-11-21T00:02:00Z"));
    // Two minutes after the start the spaces are still held: the waitlist moves by itself, and Move up is offered.
    expect(screen.getByText(/From 7:05 PM only the room counts, so they will hold a space then, ahead of Cara Lee/)).toBeInTheDocument();
    expect(screen.getByText("In the order they joined. A space that opens up goes to the first by itself.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move up: Cara Lee" })).toBeInTheDocument();
    cleanup();
    await show(fakes(tonight({ ...held, taken: 1, released: true })), new Date("2026-11-21T00:10:00Z"));
    expect(screen.getByText(/Since 7:05 PM, a space is taken by checking in/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Move up/ })).toBeNull();
  });

  it("says a check-in with no space on a full night lets them in over the limit", async () => {
    const made = await show(fakes(tonight({})));
    // Before the start, with who it puts them ahead of once only the room counts.
    expect(
      screen.getByText(
        "The meetup is full: checking someone in from here lets them in over the limit. From 7:00 PM only the room counts, so they will hold a space then, ahead of Cara Lee, 1st on the waitlist. Once Cara Lee is here, check Cara Lee in too.",
      ),
    ).toBeInTheDocument();
    // Ben has a space of his own until the start: checking him in is no exception.
    const benRow = screen.getByText("Ben Okafor", { exact: false }).closest("li")!;
    fireEvent.click(within(benRow).getByRole("button", { name: "Check in" }));
    await waitFor(() => expect(made.events.checkIn).toHaveBeenCalledWith("e2", "u-ben"));
    expect(await screen.findByText("Ben Okafor checked in.")).toBeInTheDocument();
  });
});
