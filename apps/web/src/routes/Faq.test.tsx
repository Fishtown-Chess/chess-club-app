import { render, screen, within } from "@testing-library/react";
import { DEFAULT_INITIAL_RATING } from "@fscc/rules";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue } from "../auth/auth";
import { DEMO_CLUB } from "../demo/club";
import { Faq } from "./Faq";

const CONTACT_EMAIL = DEMO_CLUB.contactEmail;

function show(status: "signed-in" | "signed-out", at = "/faq") {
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
        <Faq />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

/** The row a question is in: its <details>. */
function row(question: string): HTMLDetailsElement {
  return screen.getByText(question).closest("details")!;
}

describe("questions people ask", () => {
  it("groups the questions under the headings a first-timer meets them in", () => {
    show("signed-out");
    expect(screen.getByRole("heading", { level: 1, name: "Questions people ask" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual([
      "How a meetup works",
      "Before you come",
      "At the meetup",
      "Your game",
      "Ratings and the season",
      "Everything else",
    ]);
    expect(document.querySelectorAll("details")).toHaveLength(17);
  });

  it("has how a night works first, a row for each kind of meetup with its steps", () => {
    show("signed-out");
    const steps = (kind: string) => within(row(kind)).getAllByRole("listitem", { hidden: true }).map((step) => step.textContent);
    expect(steps("A league meetup")).toHaveLength(8);
    expect(steps("A social meetup").at(-1)).toBe("Nothing is rated. Your rating gets the night off.");
  });

  it("keeps each answer folded under its question until the row is opened", () => {
    show("signed-out");
    const bye = row("What is a bye?");
    expect(bye.open).toBe(false);
    bye.open = true; // jsdom doesn't toggle a <details> on a click
    expect(within(bye).getByText(/Your first free round of a meetup counts as a win\. A second one at that meetup scores nothing\./)).toBeInTheDocument();
  });

  it("gives the starting rating the rules package gives", () => {
    show("signed-out");
    expect(row("What is my club rating?")).toHaveTextContent(`No rating? You start at ${DEFAULT_INITIAL_RATING}.`);
  });

  // What a meetup costs and what to bring are a club's to answer, so the core asks neither.
  it("answers only what the app itself can: nothing about money, boards or a place", () => {
    show("signed-out");
    expect(screen.queryByText("Does it cost anything?")).toBeNull();
    expect(screen.queryByText("Do I need to bring a board or a clock?")).toBeNull();
    expect(row("Do I need to be good at chess?")).toHaveTextContent(
      "No. Each round you play someone on about the same score as you, so after a round or two your games are close.",
    );
  });

  it("says a social meetup sets no time control", () => {
    show("signed-out");
    expect(row("How many rounds are there, and how long is a game?")).toHaveTextContent("A social meetup sets no time control.");
  });

  it("links How we play from the dispute answer, and the club's address from the last one", () => {
    show("signed-out");
    expect(within(row("The result is wrong, or my opponent and I disagree.")).getByRole("link", { name: "How we play", hidden: true })).toHaveAttribute("href", "/rules");
    expect(within(row("Who do I ask?")).getByRole("link", { name: CONTACT_EMAIL, hidden: true })).toHaveAttribute("href", `mailto:${CONTACT_EMAIL}`);
  });

  it("lists the club's other pages, and a way to sign in only for a visitor", () => {
    const { unmount } = show("signed-out");
    const pages = document.querySelector<HTMLElement>("ul.club-pages")!;
    expect(within(pages).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["How we play", "Terms of use", "What we keep about you"]);
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
    unmount();
    show("signed-in");
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
  });
});

describe("a link to one group of questions", () => {
  it("brings that group into view, as the blog's post about the rating sends its reader", () => {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    try {
      show("signed-out", "/faq#faq-ratings");
      expect(scrolled.map((element) => element.id)).toEqual(["faq-ratings"]);
      expect(scrolled[0]).toHaveTextContent("Ratings and the season");
    } finally {
      // jsdom has none of its own.
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it("leaves the page where it is with no group named", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      show("signed-out");
      expect(scrollIntoView).not.toHaveBeenCalled();
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });
});
