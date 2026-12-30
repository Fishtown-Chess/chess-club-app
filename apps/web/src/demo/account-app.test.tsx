// "Delete my account" played through the whole app on the demo backend, as a PR preview runs it:
// from the profile to the goodbye page, signed out; then signed in again, the one page; then kept.
import { act, configure, fireEvent, getConfig, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { App } from "../App";
import { demoBackend } from "./demo";
import { playPastNightsFirst } from "./past-nights-first";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

// A walk through several screens: given the time the demo's other walks get (demo-app.test.tsx).
const findByWaits = getConfig().asyncUtilTimeout;
beforeAll(() => configure({ asyncUtilTimeout: 5_000 }));
afterAll(() => configure({ asyncUtilTimeout: findByWaits }));

describe("Delete my account in a preview", { timeout: 20_000 }, () => {
  it("marks the account, signs the player out, shows one page when they are back, and keeps it", async () => {
    const { demo, ...backend } = demoBackend(fakeStorage(), 0);
    demo.signInAs("player");
    render(
      <MemoryRouter initialEntries={["/me"]}>
        <App {...backend} />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Delete my account" }));
    const sheet = within(screen.getByRole("alertdialog", { name: "Delete your account?" }));
    fireEvent.change(sheet.getByLabelText("Type your name to confirm"), { target: { value: "Ellie Park" } });
    fireEvent.click(sheet.getByRole("button", { name: "Delete my account" }));

    // The goodbye page, signed out.
    expect(await screen.findByText("You're signed out, and your sign-ups for meetups to come have been taken back.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^Your account will be deleted on /);
    expect(await screen.findByRole("link", { name: "Sign in / Sign up" })).toBeInTheDocument();

    // Signed in again within the 30 days: one page, wherever they go.
    act(() => demo.signInAs("player"));
    fireEvent.click(screen.getByRole("link", { name: "Sign in" }));
    const keep = await screen.findByRole("button", { name: "Keep my account" });
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();

    fireEvent.click(keep);
    expect(await screen.findByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(screen.queryByText(/Your account will be deleted/)).toBeNull();
  });
});
