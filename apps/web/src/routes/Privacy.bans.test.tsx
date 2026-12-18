// What the privacy page says about a suspension and a concern, and the link the
// suspended page sends a player to.
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue } from "../auth/auth";
import { Privacy } from "./Privacy";

function show(at = "/privacy") {
  const auth: AuthValue = { state: { status: "signed-out" }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() };
  return render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[at]}>
        <Privacy />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe("what we keep about a suspension", () => {
  it("says a suspension and a concern are kept, what they hold, and who reads them", () => {
    show();
    expect(screen.getByText(/If an admin suspends you from the club: when it started, when it ends/)).toHaveTextContent(
      "who decided, why, and which of the rules of how we play it was about",
    );
    expect(screen.getByText(/any concern an organizer flagged about you/)).toBeInTheDocument();
    expect(screen.getByText(/are seen only by the club's admins/)).toHaveTextContent("You see that you're suspended and until when, but not why");
    expect(screen.getByText(/are seen only by the club's admins/)).toHaveTextContent("organizers see that you are, and nothing more");
  });

  it("says how long they are kept, and that their words go from the record of changes", () => {
    show();
    expect(screen.getByText(/a suspension for a year after it ends, and a concern for a year after it was written/)).toHaveTextContent(
      "Then we delete them, and their words go from the record of changes too.",
    );
    expect(screen.getByText(/So does any suspension or concern about you, and you can ask to leave while you're suspended\./)).toBeInTheDocument();
  });

  it("brings How long, and how to leave into view for a link to it", () => {
    const scroll = vi.fn();
    const before = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
    Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, writable: true, value: scroll });
    try {
      show("/privacy#privacy-leave");
      expect(scroll).toHaveBeenCalled();
      expect(scroll.mock.contexts[0]).toBe(document.getElementById("privacy-leave"));
      expect(document.getElementById("privacy-leave")).toHaveTextContent("How long, and how to leave");
    } finally {
      if (before) Object.defineProperty(Element.prototype, "scrollIntoView", before);
      else delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });
});
