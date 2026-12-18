import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { App } from "../App";
import { AuthContext, type AuthState, type Session, type SessionSource } from "../auth/auth";
import { canOrganize, type Role } from "../auth/roles";
import { REFRESH_AFTER_MS } from "../auth/session";
import type { EventStore } from "../events/events";
import { NOT_ORGANIZER_SENT_HOME, type OrganizerStore } from "../organize/organize";
import { AFTER_FIRST_MEETUP, RequireMember, RequireRole, RoleTakenLine } from "./guards";

// An organizer an admin makes a player again while their screen is open is sent away from the
// organizer's pages once the app reads the role again. The home screen they land on says why, in one
// line; someone who never had the role is sent home as before, with no line.

const LINE = "You aren't an organizer any more, so the organizer's pages are closed to you. If that's a mistake, ask an admin.";

const sessionOf = (id: string, roles: Role[]): Session => ({
  user: { id, email: `${id}@example.com` },
  profile: { displayName: id, confirmed: true },
  roles,
});

/** The guard and a stand-in home screen, with the signed-in state in the test's hands. */
function Screens({ start, path }: { start: Session; path: string }) {
  const [session, setSession] = useState(start);
  const state: AuthState = { status: "signed-in", session };
  return (
    <AuthContext.Provider value={{ state, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() }}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            index
            element={
              <>
                <RoleTakenLine />
                <h1>Tonight</h1>
                <Link to="/season">Season</Link>
              </>
            }
          />
          <Route
            path="season"
            element={
              <>
                <h1>Season</h1>
                <Link to="/">Home</Link>
              </>
            }
          />
          <Route element={<RequireRole allow={canOrganize} />}>
            <Route path="organize" element={<h1>Meetups</h1>} />
          </Route>
        </Routes>
      </MemoryRouter>
      {/* What reading the session again can bring: a role taken away, or someone else signed in. */}
      <button type="button" onClick={() => setSession(sessionOf(session.user.id, ["player"]))}>
        Read the role again
      </button>
      <button type="button" onClick={() => setSession(sessionOf("someone-else", ["player"]))}>
        Someone else signs in
      </button>
      <button type="button" onClick={() => setSession(sessionOf(session.user.id, [...session.roles]))}>
        Read the same role again
      </button>
    </AuthContext.Provider>
  );
}

describe("sending away someone who is no longer an organizer", () => {
  it("tells an organizer whose role was taken away why they are on the home screen", () => {
    render(<Screens start={sessionOf("priya", ["organizer"])} path="/organize" />);
    expect(screen.getByRole("heading", { name: "Meetups" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Read the role again" }));
    expect(screen.getByRole("heading", { name: "Tonight" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(LINE);
    expect(screen.getByRole("status")).toHaveClass("notice", "role-taken");
    expect(NOT_ORGANIZER_SENT_HOME).toBe(LINE);
  });

  it("says it once: going on and coming back home, the line has gone", () => {
    render(<Screens start={sessionOf("priya", ["organizer"])} path="/organize" />);
    fireEvent.click(screen.getByRole("button", { name: "Read the role again" }));
    expect(screen.getByRole("status")).toHaveTextContent(LINE);
    fireEvent.click(screen.getByRole("link", { name: "Season" }));
    fireEvent.click(screen.getByRole("link", { name: "Home" }));
    expect(screen.getByRole("heading", { name: "Tonight" })).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("sends a player who never had the role home with no line", () => {
    render(<Screens start={sessionOf("ellie", ["player"])} path="/organize" />);
    expect(screen.getByRole("heading", { name: "Tonight" })).toBeInTheDocument();
    expect(screen.queryByText(LINE)).toBeNull();
  });

  it("says nothing to someone else signed in on the same screen, as the demo's persona switch does", () => {
    render(<Screens start={sessionOf("priya", ["organizer"])} path="/organize" />);
    fireEvent.click(screen.getByRole("button", { name: "Someone else signs in" }));
    expect(screen.getByRole("heading", { name: "Tonight" })).toBeInTheDocument();
    expect(screen.queryByText(LINE)).toBeNull();
  });

  it("keeps an organizer who is still one where they are when the role is read again", () => {
    render(<Screens start={sessionOf("marcus", ["admin"])} path="/organize" />);
    fireEvent.click(screen.getByRole("button", { name: "Read the same role again" }));
    expect(screen.getByRole("heading", { name: "Meetups" })).toBeInTheDocument();
    expect(screen.queryByText(LINE)).toBeNull();
  });
});

describe("in the app, when the phone comes back out of a pocket", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads the role again, sends the organizer home and says why there", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const organizer = sessionOf("priya", ["organizer"]);
    const player = sessionOf("priya", ["player"]);
    // An admin has made Priya a player meanwhile: the next read says so.
    const refresh = vi.fn(() => Promise.resolve(player));
    const source: SessionSource = { load: () => Promise.resolve(organizer), subscribe: () => () => {}, refresh, signOut: () => Promise.resolve() };
    const events = { loadTonight: () => Promise.resolve(null), loadSeasons: () => Promise.resolve([]) } as unknown as EventStore;
    const organize = { loadNights: () => Promise.resolve([]) } as unknown as OrganizerStore;
    render(
      <MemoryRouter initialEntries={["/organize"]}>
        <App source={source} events={events} organize={organize} />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { level: 1, name: "Meetups" })).toBeInTheDocument();
    // The app starts listening for the phone waking in an effect React runs after it has drawn the
    // signed-in screen, in a task of its own, which a busy machine can run after findByRole has
    // returned. The page asks for its nights in the same pass: once they are shown, it is listening.
    await screen.findByText("No meetups yet. Make one, then open it so players can see it.");
    expect(screen.queryByText(LINE)).toBeNull();
    vi.setSystemTime(Date.now() + REFRESH_AFTER_MS + 1_000);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(LINE)).toHaveAttribute("role", "status");
    expect(screen.queryByRole("heading", { name: "Meetups" })).toBeNull();
  });
});

// The screens about other members say why they are not there yet.
describe("RequireMember", () => {
  const at = (start: Session) =>
    render(
      <AuthContext.Provider value={{ state: { status: "signed-in", session: start }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() }}>
        <MemoryRouter initialEntries={["/roster"]}>
          <Routes>
            <Route index element={<h1>Meetup</h1>} />
            <Route element={<RequireMember />}>
              <Route path="roster" element={<h1>Roster</h1>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

  it("tells an account that has never checked in when the screen will be there, with the way back", () => {
    at({ ...sessionOf("nia", ["player"]), newHere: true });
    expect(screen.getByRole("heading", { level: 1, name: "After your first meetup" })).toBeInTheDocument();
    expect(screen.getByText(AFTER_FIRST_MEETUP)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Roster" })).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Meetup" }));
    expect(screen.getByRole("heading", { level: 1, name: "Meetup" })).toBeInTheDocument();
  });

  it("lets a member through", () => {
    at(sessionOf("ana", ["player"]));
    expect(screen.getByRole("heading", { level: 1, name: "Roster" })).toBeInTheDocument();
  });
});
