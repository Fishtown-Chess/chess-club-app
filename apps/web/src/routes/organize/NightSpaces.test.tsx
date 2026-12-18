// The night form's Spaces: blank for no limit, a whole number up to 500, an even number
// suggested beside an odd one, and what a saved night had shown again. And, on a night with a limit,
// how many minutes it holds its spaces after the start: five unless said, 0 to 60.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { AuthContext, type AuthValue } from "../../auth/auth";
import type { EventStore } from "../../events/events";
import type { OrganizerNight, OrganizerStore } from "../../organize/organize";
import { NightFormRoute } from "./NightForm";

const auth: AuthValue = {
  state: { status: "signed-in", session: { user: { id: "u-olu", email: "olu@example.com" }, profile: { displayName: "Olu Adeyemi", confirmed: true }, roles: ["organizer"] } },
  refresh: () => Promise.resolve(),
  signOut: () => Promise.resolve(),
};
const NOW = new Date("2026-11-20T18:00:00Z");

const saved: OrganizerNight = {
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
  spaces: 16,
  seasonId: null,
};

function organizer() {
  return {
    loadNights: vi.fn(() => Promise.resolve([saved])),
    loadNight: vi.fn(() => Promise.resolve(saved)),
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
    loadSettled: vi.fn(() => Promise.resolve(new Map())),
  } satisfies OrganizerStore;
}

const nothing = () => Promise.resolve();
const events: EventStore = {
  loadTonight: () => Promise.resolve(null),
  loadPastNights: () => Promise.resolve([]),
  loadNight: () => Promise.resolve({ night: saved, attendees: [], rounds: [], final: null }),
  loadSeasons: () => Promise.resolve([]),
  loadSeason: () => Promise.resolve(null),
  signUp: nothing,
  withdraw: nothing,
  checkIn: nothing,
  undoCheckIn: nothing,
  reportResult: nothing,
  disputeResult: nothing,
  claimNoShow: nothing,
};

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function show(path: string, organize: OrganizerStore) {
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/organize/nights/new" element={<NightFormRoute organize={organize} events={events} now={() => NOW} />} />
          <Route path="/organize/nights/:id/edit" element={<NightFormRoute organize={organize} events={events} now={() => NOW} />} />
          <Route path="*" element={null} />
        </Routes>
        <Where />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("the night form's Spaces", () => {
  it("starts blank, for no limit, and saves none", async () => {
    const organize = organizer();
    show("/organize/nights/new", organize);
    expect(await screen.findByLabelText("Spaces")).toHaveValue("");
    expect(screen.getByText("How many can come. Blank for no limit. When it is full, players can join a waitlist.")).toBeInTheDocument();
    type("Name", "Swiss night 4");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("/organize/nights/e9")).toBeInTheDocument();
    expect(organize.createNight).toHaveBeenCalledWith(expect.objectContaining({ spaces: null }));
  });

  it("saves a limit, and suggests an even one beside an odd one without insisting", async () => {
    const organize = organizer();
    show("/organize/nights/new", organize);
    await screen.findByLabelText("Name");
    type("Name", "Swiss night 4");
    type("Spaces", "15");
    expect(screen.getByText("A full meetup of 15 has one player sitting out each round with a bye. 14 or 16 would not.")).toHaveAttribute("role", "note");
    type("Spaces", "16");
    expect(screen.queryByText(/sitting out each round/)).toBeNull();
    type("Spaces", "15");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("/organize/nights/e9")).toBeInTheDocument();
    expect(organize.createNight).toHaveBeenCalledWith(expect.objectContaining({ spaces: 15 }));
  });

  it("says what is wrong with a number it can't take, and saves nothing", async () => {
    const organize = organizer();
    show("/organize/nights/new", organize);
    await screen.findByLabelText("Name");
    type("Name", "Swiss night 4");
    type("Spaces", "600");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Spaces are a whole number from 1 to 500, or blank for no limit.");
    expect(screen.getByLabelText("Spaces")).toHaveAttribute("aria-invalid", "true");
    expect(organize.createNight).not.toHaveBeenCalled();
    // Put right, the problem goes.
    type("Spaces", "20");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows a saved night's limit, and saves a change to it, a lower one too", async () => {
    const organize = organizer();
    show("/organize/nights/e2/edit", organize);
    expect(await screen.findByLabelText("Spaces")).toHaveValue("16");
    type("Spaces", "12");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("/organize/nights/e2")).toBeInTheDocument();
    expect(organize.updateNight).toHaveBeenCalledWith("e2", expect.objectContaining({ spaces: 12 }));
  });
});

describe("the night form's \"Hold spaces after the start\"", () => {
  const HOLD = "Hold spaces after the start";
  const HINT = "Unclaimed spaces go to the room this many minutes after the start. 0 releases them at the start.";

  it("is not asked of a night with no limit, which is saved with the five minutes a night has", async () => {
    const organize = organizer();
    show("/organize/nights/new", organize);
    await screen.findByLabelText("Spaces");
    expect(screen.queryByLabelText(HOLD)).toBeNull();
    expect(screen.queryByText(HINT)).toBeNull();
    type("Name", "Swiss night 4");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("/organize/nights/e9")).toBeInTheDocument();
    expect(organize.createNight).toHaveBeenCalledWith(expect.objectContaining({ spaces: null, spacesGraceMinutes: 5 }));
  });

  it("shows under the limit once the night has one, at five minutes, and says what the minutes do", async () => {
    const organize = organizer();
    show("/organize/nights/new", organize);
    await screen.findByLabelText("Name");
    type("Name", "Swiss night 4");
    type("Spaces", "16");
    const hold = screen.getByLabelText(HOLD);
    expect(hold).toHaveValue("5");
    expect(hold).toHaveAttribute("inputmode", "numeric");
    // Under the limit: the field comes after Spaces on the form.
    expect(screen.getByLabelText("Spaces").compareDocumentPosition(hold) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The label names no unit, so the hint is read with the field.
    expect(screen.getByText(HINT)).toHaveAttribute("id", "night-spacesGrace-hint");
    expect(hold).toHaveAttribute("aria-describedby", "night-spacesGrace-hint");
    // The limit taken away again, the field goes with it.
    type("Spaces", "");
    expect(screen.queryByLabelText(HOLD)).toBeNull();
    type("Spaces", "16");
    type(HOLD, "10");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("/organize/nights/e9")).toBeInTheDocument();
    expect(organize.createNight).toHaveBeenCalledWith(expect.objectContaining({ spaces: 16, spacesGraceMinutes: 10 }));
  });

  it("takes 0, which releases the spaces at the start, and 60", async () => {
    for (const minutes of [0, 60]) {
      const organize = organizer();
      show("/organize/nights/new", organize);
      await screen.findByLabelText("Name");
      type("Name", "Swiss night 4");
      type("Spaces", "16");
      type(HOLD, String(minutes));
      fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
      expect(await screen.findByText("/organize/nights/e9")).toBeInTheDocument();
      expect(organize.createNight).toHaveBeenCalledWith(expect.objectContaining({ spacesGraceMinutes: minutes }));
      cleanup();
    }
  });

  it("says what is wrong with minutes it can't take, and saves nothing", async () => {
    const organize = organizer();
    show("/organize/nights/new", organize);
    await screen.findByLabelText("Name");
    type("Name", "Swiss night 4");
    type("Spaces", "16");
    for (const wrong of ["61", "", "2.5"]) {
      type(HOLD, wrong);
      fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Minutes to hold spaces are a whole number from 0 to 60.");
      expect(screen.getByLabelText(HOLD)).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByLabelText(HOLD)).toHaveAttribute("aria-describedby", "night-spacesGrace-problem night-spacesGrace-hint");
      expect(screen.getByLabelText(HOLD)).toHaveFocus();
    }
    expect(organize.createNight).not.toHaveBeenCalled();
    // Put right, the problem goes.
    type(HOLD, "15");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows what a saved night holds its spaces for, and saves a change to it", async () => {
    const organize = organizer();
    organize.loadNight.mockResolvedValue({ ...saved, spacesGraceMinutes: 20 });
    show("/organize/nights/e2/edit", organize);
    expect(await screen.findByLabelText(HOLD)).toHaveValue("20");
    type(HOLD, "0");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("/organize/nights/e2")).toBeInTheDocument();
    expect(organize.updateNight).toHaveBeenCalledWith("e2", expect.objectContaining({ spaces: 16, spacesGraceMinutes: 0 }));
  });
});
