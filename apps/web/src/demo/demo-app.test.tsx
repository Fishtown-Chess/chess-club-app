import { act, configure, fireEvent, getConfig, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { App } from "../App";
import { readReturnError } from "../auth/return-error";
import { DemoBar, EXPIRED_LINK } from "./DemoBar";
import { demoBackend } from "./demo";
import type { DemoStorage } from "./store";
import { playPastNightsFirst } from "./past-nights-first";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

// The whole app on the demo backend, as a PR preview runs it. Given the storage an earlier
// preview() used, it is that page loaded again.
function preview(storage: DemoStorage = fakeStorage(), at = "/") {
  const { demo, ...backend } = demoBackend(storage, 0);
  const view = render(
    <>
      <MemoryRouter initialEntries={[at]}>
        <App {...backend} />
      </MemoryRouter>
      <DemoBar demo={demo} reload={() => {}} />
    </>,
  );
  return { demo, view };
}

beforeEach(() => window.sessionStorage.clear());

/** From the club's homepage, where a visitor starts, to the sign-in screen by the header's link. */
async function toSignIn() {
  fireEvent.click(await screen.findByRole("link", { name: "Sign in / Sign up" }));
}

// Each test here walks the whole app on the demo backend through up to eight screens, as a preview
// runs it. That is slow drawing, not a race: the longest walk takes about 0.6 seconds on a quiet
// machine, but with the machine five times over-full it ran past a test's five seconds, and one
// screen past findBy's one second. These walks get the time that takes.
const findByWaits = getConfig().asyncUtilTimeout;
beforeAll(() => configure({ asyncUtilTimeout: 5_000 }));
afterAll(() => configure({ asyncUtilTimeout: findByWaits }));

describe("a preview in demo mode", { timeout: 20_000 }, () => {
  it("starts a visitor on the club's homepage, with the demo's night and Count me in, which goes to sign in", async () => {
    preview();
    expect(await screen.findByRole("heading", { level: 1, name: "Rookwood Chess Club" })).toBeInTheDocument();
    const meetups = within(screen.getByRole("region", { name: "Next meetups" }));
    // The demo's night is full or not as the demo stands; either way it has the one way on.
    fireEvent.click((await meetups.findAllByRole("link", { name: /^(Count me in|Join the waitlist)$/ }))[0]!);
    expect(await screen.findByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
  });

  it("walks a new player from the sign-in screen to the home screen with their name", async () => {
    preview();
    await toSignIn();
    // Real screens, not "Sign-in opens soon."
    fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "rosa@example.com" } });
    expect(screen.queryByText("Sign-in opens soon.")).toBeNull();
    expect(await screen.findByRole("button", { name: "Continue with Google" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: "Open the email link" }));
    expect(await screen.findByRole("heading", { name: "What should we call you?" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Name at the board"), { target: { value: "Rosa Rookie" } });
    // The first save agrees to the rules and terms.
    fireEvent.click(screen.getByRole("checkbox", { name: /^I'm \d+ or older/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    // Once, after the first save: how the night runs, read from the demo's night.
    expect(await screen.findByRole("heading", { name: "How the meetup works" })).toBeInTheDocument();
    expect(await screen.findByText(/^(Today|The next meetup) is 5 rounds, 10\+0\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(await screen.findByRole("heading", { name: "Swiss night 4" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Rosa Rookie" })).toBeInTheDocument();
  });

  it("comes back to Check your email after a reload, and the code in the pretend email still signs in", async () => {
    // A real demo keeps its state in the tab's storage, where the sign-in screen keeps the email it is waiting on.
    const first = preview(window.sessionStorage);
    await toSignIn();
    fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "rosa@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeInTheDocument();
    const code = (await screen.findByText(/^\d{6}$/)).textContent;

    first.view.unmount();
    // The tab was on the sign-in screen, and loads there again.
    preview(window.sessionStorage, "/sign-in");
    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeInTheDocument();
    expect(screen.getByText("rosa@example.com")).toBeInTheDocument();
    expect(screen.getByText(/^\d{6}$/)).toHaveTextContent(code);

    fireEvent.change(screen.getByLabelText("Code from the email"), { target: { value: code } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "What should we call you?" })).toBeInTheDocument();

    // Signed in, the tab stops waiting: viewing as a signed-out visitor shows the form again.
    fireEvent.change(screen.getByLabelText("View as"), { target: { value: "out" } });
    expect(await screen.findByLabelText("Email")).toBeInTheDocument();
  });

  it("lets a player check in for tonight and see themselves in the room", async () => {
    const { demo } = preview();
    act(() => demo.signInAs("player"));
    expect(await screen.findByRole("heading", { name: "Swiss night 4" })).toBeInTheDocument();
    // The venue opens Google Maps, on its own labelled line.
    const venue = screen.getByRole("link", { name: "The back room, open in Google Maps" });
    expect(venue.closest("dl")).toHaveTextContent("VenueThe back roomFormat5 rounds of Swiss, 10+0");
    expect(screen.getByRole("heading", { name: "Here · 5" })).toBeInTheDocument();

    // No offer to go on the home screen at the door.
    expect(screen.queryByRole("region", { name: "Put it on your home screen" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));
    expect(await screen.findByText(/You're checked in\./)).toBeInTheDocument();
    // After it, the demo shows the iPhone steps in any browser, so the offer can be looked at.
    expect(within(screen.getByRole("region", { name: "Put it on your home screen" })).getByText("Add to Home Screen")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Here · 6" })).toBeInTheDocument();
    const here = within(screen.getByRole("region", { name: "Here" })).getAllByRole("listitem");
    // Everyone with their club rating as it stands after the season's three nights, but
    // Ellie, who hid hers: not even she sees it beside her name.
    expect(here.map((li) => li.textContent)).toContainEqual("Ellie Park (you)");
    expect(here.map((li) => li.textContent)).toContainEqual(expect.stringMatching(/^Dmitri Volkov \(\d+\)$/));

    // The demo bar moves the evening on, and the screen follows without a reload.
    fireEvent.change(screen.getByLabelText("Meetup"), { target: { value: "cancelled" } });
    expect(await screen.findByText("This meetup is cancelled.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Meetup"), { target: { value: "none" } });
    expect(await screen.findByRole("heading", { name: "No meetup on the calendar" })).toBeInTheDocument();
  });

  it("walks a Google sign-up through the profile screen once, with the name Google gave", async () => {
    preview();
    await toSignIn();
    fireEvent.click(await screen.findByRole("button", { name: "Continue with Google" }));
    expect(await screen.findByRole("heading", { name: "Is this the name you go by?" })).toBeInTheDocument();
    expect(await screen.findByLabelText("Name at the board")).toHaveValue("Gina Okafor");

    // Accept the name as it is, and agree to the rules and terms.
    fireEvent.click(screen.getByRole("checkbox", { name: /^I'm \d+ or older/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("heading", { name: "How the meetup works" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(await screen.findByRole("heading", { name: "Swiss night 4" })).toBeInTheDocument();

    // Back on the profile later, it is an ordinary edit, headed with her name.
    fireEvent.click(screen.getByRole("link", { name: "Gina Okafor" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Gina Okafor" })).toBeInTheDocument();
  });

  it("shows the organizer and admin views from the demo bar", async () => {
    preview();
    fireEvent.change(screen.getByLabelText("View as"), { target: { value: "organizer" } });
    expect(await screen.findByRole("link", { name: "Organize" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "People and roles" })).toBeNull();

    fireEvent.change(screen.getByLabelText("View as"), { target: { value: "admin" } });
    expect(await screen.findByRole("link", { name: "People and roles" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Marcus Bell" })).toBeInTheDocument();
  });

  // The demo's room is five, so it shows a small-room night as it stands.
  it("shows a small-room night: the organizer is offered a round robin, pairs it, and finds her own board at home", async () => {
    preview();
    fireEvent.change(screen.getByLabelText("View as"), { target: { value: "organizer" } });
    fireEvent.click(await screen.findByRole("link", { name: "Organize" }));
    fireEvent.click(await screen.findByRole("link", { name: /Swiss night 4/ }));
    const rounds = within(await screen.findByRole("region", { name: "Rounds" }));

    // Five are checked in. Swiss pairing would sit the lowest rated out; the round robin starts with the top seed.
    expect(await rounds.findByText("5 checked in. If paired now, Owen Fitzgerald sits out with the bye.")).toBeInTheDocument();
    expect(rounds.getByRole("heading", { name: "Or a round robin" })).toBeInTheDocument();
    expect(rounds.getByText("With 5 here, everyone can play everyone once in 5 rounds, and nobody meets twice.")).toBeInTheDocument();
    expect(
      rounds.getByText("Each round one person sits out with a point, a different one every time. Marcus Bell sits out round 1."),
    ).toBeInTheDocument();

    fireEvent.click(rounds.getByRole("button", { name: "Pair a round robin" }));
    expect(await screen.findByRole("heading", { name: "Round 1, all boards" })).toBeInTheDocument();
    // The offer is gone, and the page says what kind of night it now is.
    expect(await screen.findByText("A round robin: everyone plays everyone once. Round 2 of 5 is next.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pair a round robin" })).toBeNull();
    const boards = within(screen.getByRole("region", { name: "Round 1" })).getAllByRole("listitem");
    expect(boards.map((item) => item.textContent)).toEqual([
      expect.stringMatching(/Priya Raman.*Owen Fitzgerald/),
      expect.stringMatching(/Jamal Carter.*Dmitri Volkov/),
      expect.stringMatching(/Marcus Bell.*Bye/),
    ]);

    // The big screen shows a round from the schedule like any other: its boards, and who sits out.
    fireEvent.click(screen.getByRole("link", { name: "Put it on the big screen" }));
    const pairings = within(await screen.findByRole("table", { name: "Round 1 pairings" }));
    expect(pairings.getAllByRole("row").map((row) => row.textContent)).toEqual([
      expect.stringContaining("White"),
      expect.stringMatching(/^1Priya RamanOwen Fitzgerald/),
      expect.stringMatching(/^2Jamal CarterDmitri Volkov/),
    ]);
    expect(screen.getByText("Round 1 of 5")).toBeInTheDocument();
    expect(document.querySelector(".big-bye")).toHaveTextContent("Bye Marcus Bell");
    fireEvent.click(screen.getByRole("link", { name: "Back to the app" }));
    expect(await screen.findByText("A round robin: everyone plays everyone once. Round 2 of 5 is next.")).toBeInTheDocument();

    // For a player it is just their board: the organizer plays too, and has White on board 1.
    fireEvent.click(screen.getByRole("link", { name: "Meetup" }));
    const card = await screen.findByRole("status", { name: "Your game" });
    expect(screen.getByText("Round 1 of 5")).toHaveClass("tonight-round");
    expect(card).toHaveTextContent(/^Your board 1/);
    expect(card).toHaveTextContent("White: Priya Raman (you)");
    expect(card).toHaveTextContent(/Black: Owen Fitzgerald/);
    expect(card).toHaveTextContent("You have White. 10+0.");
  });

  it("uses an address for 'Try an expired link' that the app reads as an expired link", () => {
    expect(readReturnError({ search: "?demo=1", hash: EXPIRED_LINK })).toBe("link-expired");
  });
});
