import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue } from "../auth/auth";
import { DEMO_CLUB } from "../demo/club";
import { HELP_OR_HOST_ID, TERMS_VERSION } from "../terms/terms";
import { DEFAULT_WORDING } from "../wording/defaults";
import { Rules } from "./Rules";

// The core's own rules: what these tests read, whatever a club has written for itself.
const { groups, ifSomethingIsWrong, whatHappens } = DEFAULT_WORDING.rules;

const CONTACT_EMAIL = DEMO_CLUB.contactEmail;

function show(status: "signed-in" | "signed-out", at = "/rules") {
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
        <Rules />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

/** Every anchor on the page, in order: each heading's, then its rules'. */
const anchors = [...groups, ifSomethingIsWrong, whatHappens].flatMap((group) => [group.id, ...group.rules.map((rule) => rule.id)]);

describe("how we play", () => {
  it("is the rules of engagement, under the headings the ticket gives, in its order", () => {
    show("signed-out");
    expect(screen.getByRole("heading", { level: 1, name: "How we play" })).toBeInTheDocument();
    expect(screen.getByText("The rules of engagement: what we ask of everyone at a club meetup.")).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual([
      "Settling your own game",
      "Touch-move",
      "Illegal moves",
      "Draws",
      "Still can't agree?",
      "Fair play",
      "With each other",
      "Photos",
      "The venue",
      "If something's wrong",
      "What happens if a rule is broken",
      "Want to help, or host a meetup?",
    ]);
  });

  it("says plainly what isn't OK, and what can mean an immediate ban", () => {
    show("signed-out");
    const board = within(screen.getByRole("region", { name: "Fair play" }));
    expect(board.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "No coaching someone else's game while it's on.",
      "No engines, apps or outside help during a game. That's cheating.",
    ]);
    const others = within(screen.getByRole("region", { name: "With each other" }));
    expect(others.getByText('Respect "no" the first time.')).toBeInTheDocument();
    expect(others.getByText("The club welcomes every level, every background and every gender.")).toBeInTheDocument();
    expect(screen.getByText("They decide, and their decision stands for that meetup.")).toBeInTheDocument();
    expect(screen.getByText("No photos or video of someone without their OK.")).toBeInTheDocument();
    expect(screen.getByText("Cheating or threats can mean an immediate ban.")).toBeInTheDocument();
  });

  it("lets players settle their own games, with the standard rules and the organizer as the fallback", () => {
    show("signed-out");
    const settle = within(screen.getByRole("region", { name: "Settling your own game" }));
    expect(settle.getByText(/^Most games here settle themselves\./)).toBeInTheDocument();
    // One paragraph, where it was "Step 1" and a list.
    expect(
      settle.getByText(
        "Before you start, agree on how you'll play. Pick touch-move (if you touch a piece, you have to move it) or take-backs (you can undo a move). Whatever you agree on is the rule for that game only.",
      ),
    ).toBeInTheDocument();
    expect(settle.queryByText(/^Step 1/)).toBeNull();
    expect(settle.getByText("If you don't agree on anything, use these standard rules.")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Touch-move" })).getByText(/say "adjust" first\.$/)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Illegal moves" })).getByText(/Nobody loses time\.$/)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Draws" })).getAllByRole("listitem")).toHaveLength(6);
    const steps = within(screen.getByRole("region", { name: "Still can't agree?" }));
    expect(steps.getAllByRole("listitem").slice(1).map((item) => item.textContent)).toEqual([
      "Stop the clock.",
      "Ask whoever's running the meetup to help.",
      "They decide, and their decision stands for that meetup.",
    ]);
  });

  it("gives the club's address for a report, and says it is kept private", () => {
    show("signed-out");
    const wrong = within(screen.getByRole("region", { name: "If something's wrong" }));
    expect(wrong.getByRole("link", { name: CONTACT_EMAIL })).toHaveAttribute("href", `mailto:${CONTACT_EMAIL}`);
    expect(wrong.getByRole("listitem")).toHaveTextContent("Reports are taken seriously and kept private.");
  });

  it("gives every heading and every rule an anchor of its own, so the ban screen can name one", () => {
    const { container } = show("signed-out");
    expect(new Set(anchors).size).toBe(anchors.length);
    for (const id of anchors) expect(container.querySelector(`#${id}`), id).not.toBeNull();
    // The ids are what other screens link to. Changing one breaks those links: add one instead.
    expect(anchors).toEqual([
      "settling-your-own-game",
      "settle-it-yourselves",
      "agree-before-you-start",
      "standard-rules",
      "touching-pieces",
      "touch-move",
      "illegal-moves",
      "illegal-move",
      "draws",
      "when-its-a-draw",
      "still-cant-agree",
      "disputes",
      "fair-play",
      "no-coaching",
      "no-outside-help",
      "with-each-other",
      "no-harassment",
      "respect-no",
      "everyone-welcome",
      "photos",
      "photos-ok",
      "the-venue",
      "venue-rules",
      "venue-staff",
      "the-boards",
      "if-something-is-wrong",
      "tell-us",
      "what-happens",
      "a-quiet-word",
      "suspension-or-ban",
      "immediate-ban",
    ]);
    expect(container.querySelector("#no-outside-help")).toHaveTextContent(/^No engines, apps or outside help/);
  });

  it("brings the rule a link names into view", () => {
    const scrolled: Element[] = [];
    const scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      show("signed-in", "/rules#no-outside-help");
      expect(scrolled.map((element) => element.id)).toEqual(["no-outside-help"]);
    } finally {
      // jsdom has none of its own.
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it("ends with how to help at nights or host your own, by email, with its own anchor", () => {
    const { container } = show("signed-out", `/rules#${HELP_OR_HOST_ID}`);
    const section = screen.getByRole("region", { name: "Want to help, or host a meetup?" });
    expect(section).toHaveAttribute("id", HELP_OR_HOST_ID);
    // The last section on the page: after it come only the version line and the other pages.
    expect([...container.querySelectorAll("section")].at(-1)).toBe(section);
    expect(section).toHaveTextContent(
      `If you'd like to help at meetups, or host one, write to the organizers at ${CONTACT_EMAIL}. Tell us a little about yourself and the place you have in mind.`,
    );
    expect(within(section).getByRole("link", { name: CONTACT_EMAIL })).toHaveAttribute("href", `mailto:${CONTACT_EMAIL}`);
  });

  it("says which version it is, with the terms, and when it last changed", () => {
    show("signed-out");
    expect(screen.getByText(`Version ${TERMS_VERSION}, with the terms of use. Last changed ${DEFAULT_WORDING.terms.changed}.`)).toBeInTheDocument();
  });

  it("links to the other two pages anyone can read, and not to itself", () => {
    show("signed-out");
    expect(screen.getByRole("link", { name: "Terms of use" })).toHaveAttribute("href", "/terms");
    expect(screen.getByRole("link", { name: "What we keep about you" })).toHaveAttribute("href", "/privacy");
    expect(screen.queryByRole("link", { name: "How we play" })).toBeNull();
  });

  it("offers a signed-out visitor the way to sign in", () => {
    show("signed-out");
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
  });

  it("does not offer it to a signed-in player", () => {
    show("signed-in");
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  });

  it("has no em dashes and no exclamation marks", () => {
    const { container } = show("signed-out");
    expect(container.textContent).not.toMatch(/[—–!]|\p{Extended_Pictographic}/u);
  });
});
