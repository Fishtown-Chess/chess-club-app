import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useRef, useState } from "react";
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import { DEMO_CLUB } from "../demo/club";
import { titleFor as titleForClub, usePage } from "./usePage";

const CLUB = DEMO_CLUB.name;
const titleFor = (heading: string | null | undefined) => titleForClub(heading, CLUB);

describe("titleFor", () => {
  it("ends with whichever club the page is for", () => {
    expect(titleForClub("Tonight", "Riverside Chess")).toBe("Tonight · Riverside Chess");
    expect(titleForClub("Riverside Chess", "Riverside Chess")).toBe("Riverside Chess");
    expect(titleForClub(null, "Riverside Chess")).toBe("Riverside Chess");
  });

  it("puts the page's heading before the club's name", () => {
    expect(titleFor("Tonight")).toBe("Tonight · Rookwood Chess Club");
  });

  it("tidies the heading's spacing", () => {
    expect(titleFor("  Swiss\n  night 4 ")).toBe("Swiss night 4 · Rookwood Chess Club");
  });

  it("is the club's name alone for a page with no heading", () => {
    expect(titleFor(null)).toBe(CLUB);
    expect(titleFor(undefined)).toBe(CLUB);
    expect(titleFor("   ")).toBe(CLUB);
  });

  it("is the club's name once for the homepage, whose heading is the club's name", () => {
    expect(titleFor(CLUB)).toBe("Rookwood Chess Club");
    expect(titleFor(` ${CLUB}\n`)).toBe(CLUB);
  });
});

// A stand-in for the app's layout: a header with links, the page, and what real pages have that
// matters here: a screen that loads before it has a heading, one that refreshes itself, and
// fields, inside the page and outside it. The tests make things happen in it, without touching the
// page as a player would, by sending these.
const happenings = new EventTarget();
/** A screen that was loading has what it fetched. */
const arrive = () => act(() => void happenings.dispatchEvent(new Event("arrive")));
/** A screen looks again on its own. */
const refresh = () => act(() => void happenings.dispatchEvent(new Event("refresh")));
/** The app itself changes the address: a guard, or a save that sends the player on. */
const sendTo = (path: string) => act(() => void happenings.dispatchEvent(new CustomEvent("send", { detail: path })));

function useHappening(name: string, run: (event: Event) => void) {
  useEffect(() => {
    happenings.addEventListener(name, run);
    return () => happenings.removeEventListener(name, run);
  });
}

/** Loads first, like a screen that fetches: "Loading the season…", then its heading. */
function Loads() {
  const [ready, setReady] = useState(false);
  useHappening("arrive", () => setReady(true));
  return ready ? <h1>Season 1</h1> : <p>Loading the season…</p>;
}

/** Looks again on its own, like the Meetup screen: what is under the heading changes, and once the heading does. */
function Refreshes() {
  const [looks, setLooks] = useState(0);
  useHappening("refresh", () => setLooks((n) => n + 1));
  return (
    <>
      <h1>Swiss night {looks > 1 ? 5 : 4}</h1>
      <p>Looked {looks} times.</p>
      <button type="button">Check in</button>
    </>
  );
}

function Layout() {
  const main = useRef<HTMLElement>(null);
  const skip = usePage(main);
  const navigate = useNavigate();
  const location = useLocation();
  useHappening("send", (event) => void navigate((event as CustomEvent<string>).detail, { replace: true }));
  return (
    <>
      <a href="#main" onClick={skip}>
        Skip to the main content
      </a>
      <nav>
        <Link to="/">Home</Link>
        <Link to="/season">Season</Link>
        <Link to="/tonight">Tonight</Link>
        <Link to="/form">Form</Link>
      </nav>
      <main id="main" ref={main} tabIndex={-1}>
        <Routes>
          <Route path="/" element={<h1>Home</h1>} />
          <Route path="/season" element={<Loads />} />
          <Route path="/tonight" element={<Refreshes />} />
          <Route
            path="/form"
            element={
              <>
                <h1>New meetup</h1>
                <input aria-label="Name" />
              </>
            }
          />
          <Route path="/empty" element={<p>Nothing with a heading.</p>} />
        </Routes>
      </main>
      <select aria-label="View as">
        <option>Player</option>
      </select>
      <p data-testid="where">{location.pathname + location.hash}</p>
    </>
  );
}

function show(path = "/") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Layout />
    </MemoryRouter>,
  );
}

const heading = () => screen.getByRole("heading", { level: 1 });
const follow = (name: string) => fireEvent.click(screen.getByRole("link", { name }));
/** Lets what watches the page see what changed in it. */
const settle = () => act(() => Promise.resolve());

describe("the page's title", () => {
  it("is the page's heading and the club's name", () => {
    show("/");
    expect(document.title).toBe("Home · Rookwood Chess Club");
  });

  it("is the club's name alone until a screen that loads has its heading", async () => {
    show("/season");
    expect(document.title).toBe(CLUB);
    arrive();
    await settle();
    expect(document.title).toBe("Season 1 · Rookwood Chess Club");
  });

  it("follows a link to the next page, and a heading that changes under it", async () => {
    show("/");
    follow("Tonight");
    expect(document.title).toBe("Swiss night 4 · Rookwood Chess Club");
    refresh();
    refresh();
    await settle();
    expect(document.title).toBe("Swiss night 5 · Rookwood Chess Club");
  });

  it("goes back to the club's name on a page with no heading", () => {
    show("/");
    sendTo("/empty");
    expect(document.title).toBe(CLUB);
  });
});

describe("focus after a link is followed", () => {
  it("moves to the new page's heading, which is not a stop for the Tab key", () => {
    show("/");
    follow("Tonight");
    expect(heading()).toHaveTextContent("Swiss night 4");
    expect(heading()).toHaveFocus();
    expect(heading()).toHaveAttribute("tabindex", "-1");
  });

  it("moves for each page followed to, not only the first", () => {
    show("/");
    follow("Tonight");
    expect(heading()).toHaveFocus();
    follow("Form");
    expect(heading()).toHaveTextContent("New meetup");
    expect(heading()).toHaveFocus();
    follow("Home");
    expect(heading()).toHaveTextContent("Home");
    expect(heading()).toHaveFocus();
  });

  it("waits for the heading of a screen that loads first", async () => {
    show("/");
    follow("Season");
    expect(screen.getByText("Loading the season…")).toBeInTheDocument();
    expect(screen.queryByRole("heading")).toBeNull();
    arrive();
    await settle();
    expect(heading()).toHaveTextContent("Season 1");
    expect(heading()).toHaveFocus();
  });

  it("does not move on the first page of a visit", () => {
    show("/tonight");
    expect(heading()).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("does not move when the app changes the address before anyone has touched the page", () => {
    // A guard sending a signed-out visitor to the sign-in screen as the app loads.
    show("/");
    sendTo("/tonight");
    expect(heading()).toHaveTextContent("Swiss night 4");
    expect(heading()).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("moves when the app changes the address after someone has used the page", () => {
    // Saving a form, or signing in, sends the player on: that is a new page for them.
    show("/form");
    fireEvent.keyDown(screen.getByLabelText("Name"), { key: "Enter" });
    sendTo("/tonight");
    expect(heading()).toHaveFocus();
  });

  it("does not move when a screen refreshes itself", async () => {
    show("/");
    follow("Tonight");
    expect(heading()).toHaveFocus();
    // The player moves on to a button; the screen looks again behind them, twice.
    screen.getByRole("button", { name: "Check in" }).focus();
    refresh();
    await settle();
    refresh();
    await settle();
    expect(heading()).toHaveTextContent("Swiss night 5");
    expect(screen.getByRole("button", { name: "Check in" })).toHaveFocus();
  });

  it("never takes focus out of a field someone is typing in", () => {
    show("/");
    follow("Form");
    // The demo's strip has a field outside the page, and choosing in it changes the address.
    const field = screen.getByLabelText("View as");
    field.focus();
    sendTo("/tonight");
    expect(heading()).toHaveTextContent("Swiss night 4");
    expect(field).toHaveFocus();
  });

  it("leaves the page scrolled where it is", () => {
    show("/");
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    follow("Tonight");
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    focus.mockRestore();
  });
});

describe("the skip link", () => {
  it("puts focus on the page, and leaves the address alone", () => {
    show("/tonight");
    fireEvent.click(screen.getByRole("link", { name: "Skip to the main content" }));
    expect(screen.getByRole("main")).toHaveFocus();
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/tonight$/);
  });
});
