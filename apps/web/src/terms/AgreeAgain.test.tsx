import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue, type Session } from "../auth/auth";
import type { ProfileStore } from "../profile/profile";
import { AgreeAgain } from "./AgreeAgain";
import { Agreement } from "./Agreement";
import { ClubPages } from "./ClubPages";
import { agreement, TERMS_VERSION, TermsChangedError } from "./terms";

const ID = "a0000000-0000-4000-8000-000000000020";
const sessionAgreedTo = (termsVersion: number | null): Session => ({
  user: { id: ID, email: "ellie.park@example.com" },
  profile: { displayName: "Ellie Park", confirmed: true, termsVersion },
  roles: ["player"],
});

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const settle = (run: () => void = () => {}) => act(() => Promise.resolve().then(run));

function show(termsVersion: number | null = null) {
  const agreeing = deferred();
  const store = { agree: vi.fn<ProfileStore["agree"]>(() => agreeing.promise) };
  const auth: AuthValue = {
    state: { status: "signed-in", session: sessionAgreedTo(termsVersion) },
    refresh: vi.fn(() => Promise.resolve()),
    signOut: vi.fn(() => Promise.resolve()),
  };
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter>
        <AgreeAgain profiles={store as unknown as ProfileStore} />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
  return { store, auth, agreeing };
}

const box = () => screen.getByRole<HTMLInputElement>("checkbox", { name: agreement() });
const carryOn = () => screen.getByRole<HTMLButtonElement>("button", { name: /^(Carry on|Saving)$/ });

describe("the screen that asks a player to agree again", () => {
  it("asks a player from before there were any rules and terms, with one tick, leading the screen", () => {
    show(null);
    const heading = screen.getByRole("heading", { level: 1, name: "Before your next game" });
    expect(heading.nextElementSibling).toHaveTextContent(
      "The club has written down how we play, and its terms of use. Read them, then tick the box to carry on.",
    );
    expect(box()).not.toBeChecked();
    expect(carryOn()).toHaveClass("button-primary");
  });

  it("says the rules or terms have changed to a player who agreed to an older version", () => {
    show(TERMS_VERSION - 1);
    expect(screen.getByRole("heading", { level: 1, name: "The rules or terms have changed" })).toBeInTheDocument();
    expect(screen.getByText("Read them again, then tick the box to carry on.")).toBeInTheDocument();
  });

  it("will not carry on without the tick, and says why", () => {
    const { store } = show();
    fireEvent.click(carryOn());
    expect(store.agree).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Tick the box to say you're 18 or older and you agree.");
    expect(box()).toHaveFocus();
    fireEvent.click(box());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("agrees to this version, then catches the session up, which lets the page they opened through", async () => {
    const { store, auth, agreeing } = show();
    fireEvent.click(box());
    fireEvent.click(carryOn());
    expect(store.agree).toHaveBeenCalledExactlyOnceWith(ID, TERMS_VERSION);
    expect(carryOn()).toHaveTextContent("Saving");
    expect(carryOn()).toBeDisabled();
    // Twice is once: the button waits.
    fireEvent.click(carryOn());
    expect(store.agree).toHaveBeenCalledOnce();
    expect(auth.refresh).not.toHaveBeenCalled();
    await settle(agreeing.resolve);
    expect(auth.refresh).toHaveBeenCalledOnce();
  });

  it("says so when it didn't save, and lets them try again", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { store, agreeing } = show();
    fireEvent.click(box());
    fireEvent.click(carryOn());
    await settle(() => agreeing.reject(new Error("offline")));
    expect(screen.getByRole("alert")).toHaveTextContent("That didn't save. Check your connection and try again.");
    expect(carryOn()).toBeEnabled();
    expect(store.agree).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it("says to reload when the version went up while the page was open", async () => {
    const { auth, agreeing } = show();
    fireEvent.click(box());
    fireEvent.click(carryOn());
    await settle(() => agreeing.reject(new TermsChangedError()));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The rules and terms changed while this page was open. Reload the page to read them, then tick the box.",
    );
    expect(auth.refresh).not.toHaveBeenCalled();
  });

  it("keeps the three pages anyone can read, and the way out, under it", () => {
    const { auth } = show();
    for (const [name, href] of [
      ["How we play", "/rules"],
      ["Terms of use", "/terms"],
      ["What we keep about you", "/privacy"],
    ] as const) {
      expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
    }
    const out = screen.getByRole("button", { name: "Sign out" });
    expect(out).toHaveClass("button-quiet");
    fireEvent.click(out);
    expect(auth.signOut).toHaveBeenCalledOnce();
  });

  it("has no em dashes and no exclamation marks", () => {
    show();
    expect(document.body.textContent).not.toMatch(/[—–!]|\p{Extended_Pictographic}/u);
  });
});

describe("the tick itself", () => {
  function tick(problem = false) {
    const onChange = vi.fn();
    render(
      <MemoryRouter>
        <form>
          <Agreement checked={false} onChange={onChange} problem={problem} />
        </form>
      </MemoryRouter>,
    );
    return onChange;
  }

  it("is named by the agreement's words, and the whole line ticks it", () => {
    const onChange = tick();
    expect(box()).toHaveAccessibleName(agreement());
    fireEvent.click(screen.getByText(/I'm 18 or older/));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("opens either page in a new tab, and says so to a screen reader", () => {
    tick();
    for (const name of ["rules of engagement", "terms of use"]) {
      const link = screen.getByRole("link", { name });
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener");
      expect(link).toHaveAccessibleDescription("Opens in a new tab");
    }
  });

  it("says what to do when it was left empty", () => {
    tick(true);
    expect(box()).toHaveAttribute("aria-invalid", "true");
    expect(box()).toHaveAccessibleDescription("Tick the box to say you're 18 or older and you agree.");
  });
});

describe("the club's pages", () => {
  it("are the four anyone can read, one line each, leaving out the page they are on", () => {
    render(
      <MemoryRouter>
        <ClubPages except="/terms" />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Questions people ask", "How we play", "What we keep about you"]);
  });
});
