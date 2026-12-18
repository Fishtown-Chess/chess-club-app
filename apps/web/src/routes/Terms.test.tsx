import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue } from "../auth/auth";
import { TERMS_VERSION } from "../terms/terms";
import { DEFAULT_WORDING } from "../wording/defaults";
import { setWording } from "../wording/wording";
import { Terms } from "./Terms";

afterEach(() => setWording(DEFAULT_WORDING));

function show(status: "signed-in" | "signed-out", at = "/terms") {
  const auth: AuthValue = {
    state:
      status === "signed-in"
        ? {
            status,
            session: { user: { id: "u1", email: "sam@example.com" }, profile: { displayName: "Sam", confirmed: true }, roles: ["player"] },
          }
        : { status },
    refresh: () => Promise.resolve(),
    signOut: () => Promise.resolve(),
  };
  return render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[at]}>
        <Terms />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

const terms = () => within(screen.getByRole("region", { name: "The terms" })).getAllByRole("listitem");

describe("the terms of use", () => {
  it("opens with what the club uses the app for, in the club's name, before anything else", () => {
    show("signed-out");
    const heading = screen.getByRole("heading", { level: 1, name: "Terms of use" });
    const opening = heading.nextElementSibling;
    expect(opening).toHaveTextContent(/^What this is\. Rookwood Chess Club uses this app to organize its chess meetups: /);
    expect(opening?.querySelector("strong")).toHaveTextContent("What this is.");
    expect(opening).toHaveAttribute("id", "what-this-is");
    // The core promises nothing about money: the terms come straight after.
    expect(opening?.nextElementSibling).toBe(screen.getByRole("region", { name: "The terms" }));
  });

  it("puts a club's promise under the opening: in bold, what it means line by line, then what follows", () => {
    setWording({
      ...DEFAULT_WORDING,
      terms: {
        ...DEFAULT_WORDING.terms,
        pledge: { lead: "We never charge.", means: ["No fees.", "No tips."], then: ["Asked for money? Write to {email-breaks}.", "The venue is the venue."] },
      },
    });
    show("signed-out");
    const lead = screen.getByRole("heading", { level: 1, name: "Terms of use" }).nextElementSibling!.nextElementSibling!;
    expect(lead).toHaveTextContent("We never charge. That means:");
    expect(lead.querySelector("strong")).toHaveTextContent("We never charge.");
    const list = lead.nextElementSibling as HTMLElement;
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["No fees.", "No tips."]);
    expect(list.nextElementSibling).toHaveTextContent("Asked for money? Write to hello@rookwood.example.com.");
    expect(screen.getByRole("link", { name: "hello@rookwood.example.com" })).toHaveAttribute(
      "href",
      "mailto:hello@rookwood.example.com",
    );
    expect(list.nextElementSibling?.nextElementSibling).toHaveTextContent("The venue is the venue.");
  });

  // No screen calls putting your name down for a night "signing up". An organizer
  // changes an unclear name; "rename" read as taking it away.
  it("says what the app is for in the app's own words, and that an organizer may change an unclear name", () => {
    show("signed-out");
    const line = (id: string) => document.getElementById(id)!;
    expect(line("what-the-app-is-for")).toHaveTextContent("want to play: saying you're coming, check-in, pairings,");
    expect(line("what-the-app-is-for")).not.toHaveTextContent(/signing up/);
    expect(line("accounts")).toHaveTextContent("An organizer may change an unclear display name.");
  });

  it("lists every term, each opening with its plain sentence", () => {
    show("signed-out");
    expect(terms().map((term) => term.querySelector("strong")?.textContent)).toEqual([
      "Who we are.",
      "What the app is for.",
      "You come at your own risk.",
      "Venues.",
      "Other players.",
      "Age.",
      "The app is provided as is.",
      "No liability.",
      "You cover your own actions.",
      "Accounts.",
      "Photos and what you post.",
      "Your data.",
      "Changes.",
      "If part of this doesn't hold, and which law applies.",
    ]);
  });

  it("says the age the tick box says, and what the app does when the terms change", () => {
    const { container } = show("signed-out");
    const byId = (id: string) => container.querySelector(`#${id}`);
    expect(byId("age")).toHaveTextContent(`Age. You must be ${DEFAULT_WORDING.terms.minimumAge} or older to sign up.`);
    expect(byId("your-own-risk")).toHaveTextContent("you release the club and the people who run it from any claim");
    expect(byId("changes")).toHaveTextContent("for a significant change we'll ask you to agree again the next time you open the app.");
  });

  // What only a club can decide is the club's to write: the core's terms name no money, no place and no law.
  it("names no club, city or country, and makes no promise about money", () => {
    const { container } = show("signed-out");
    expect(container.textContent?.replaceAll("Rookwood Chess Club", "")).not.toMatch(
      /Rookwood|Pennsylvania|USCF|free|fee|volunteer|alcohol|hobby|business/i,
    );
    expect(container.querySelector("#whole-agreement")).toHaveTextContent("governed by the law of the place where the club meets.");
  });

  it("names no ticket or decision: those are for the people who build it", () => {
    const { container } = show("signed-out");
    expect(container.textContent).not.toMatch(/#\d|decision \d|\/privacy/i);
  });

  it("links to the rules and to what we keep about you where the terms name them", () => {
    const { container } = show("signed-out");
    expect(within(container.querySelector("#other-players")!).getByRole("link", { name: "rules of engagement" })).toHaveAttribute("href", "/rules");
    expect(within(container.querySelector("#photos")!).getByRole("link", { name: "what we keep about you" })).toHaveAttribute("href", "/privacy");
    expect(within(container.querySelector("#your-data")!).getByRole("link", { name: "what we keep about you" })).toHaveAttribute("href", "/privacy");
  });

  it("gives every term an anchor of its own that does not change", () => {
    const { container } = show("signed-out");
    const ids = [DEFAULT_WORDING.terms.opening.id, ...DEFAULT_WORDING.terms.terms.map((term) => term.id)];
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(container.querySelector(`#${id}`), id).not.toBeNull();
    expect(ids).toEqual([
      "what-this-is",
      "who-we-are",
      "what-the-app-is-for",
      "your-own-risk",
      "venues",
      "other-players",
      "age",
      "as-is",
      "no-liability",
      "your-own-actions",
      "accounts",
      "photos",
      "your-data",
      "changes",
      "whole-agreement",
    ]);
  });

  it("says which version it is, with how we play, and when it last changed", () => {
    show("signed-out");
    expect(screen.getByText(`Version ${TERMS_VERSION}, with how we play. Last changed ${DEFAULT_WORDING.terms.changed}.`)).toBeInTheDocument();
  });

  it("links to the other pages anyone can read, and offers a signed-out visitor the way to sign in", () => {
    show("signed-out");
    const foot = screen.getByRole("link", { name: "How we play" }).closest("ul")!;
    expect(within(foot).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/faq", "/rules", "/privacy"]);
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
  });

  it("does not offer a signed-in player the way to sign in", () => {
    show("signed-in");
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  });

  it("has no em dashes and no exclamation marks", () => {
    const { container } = show("signed-out");
    expect(container.textContent).not.toMatch(/[—–!]|\p{Extended_Pictographic}/u);
  });
});
