// For a test of a wording other than the core's: a page that reads it, drawn with it as a signed-out
// visitor sees it. A club's own tests, beside its words in club/wording, pin them through this, since
// a file up there can reach the app's code but not the libraries the app is built on.
import { act, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { AuthContext, type AuthValue, type SignInMethods } from "../auth/auth";
import { About } from "../routes/About";
import { Faq } from "../routes/Faq";
import { Landing } from "../routes/Landing";
import { Privacy } from "../routes/Privacy";
import { Rules } from "../routes/Rules";
import { SignIn } from "../routes/SignIn";
import { Terms } from "../routes/Terms";
import { Agreement } from "../terms/Agreement";
import { DEFAULT_WORDING } from "./defaults";
import type { Wording } from "./types";
import { setWording } from "./wording";

/** The pages that read the wording. "/tick" is the box that agrees to the rules and terms, left empty. */
export type WordingPage = "/" | "/about" | "/rules" | "/terms" | "/privacy" | "/faq" | "/sign-in" | "/tick";

const SIGNED_OUT: AuthValue = { state: { status: "signed-out" }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() };

/** A way to sign in that is never used: the screen is only read. */
const SIGN_IN: SignInMethods = {
  sendMagicLink: () => Promise.resolve(),
  verifyEmailCode: () => Promise.resolve(),
  googleAvailable: () => Promise.resolve(false),
  signInWithGoogle: () => Promise.resolve(),
};

// Every test after one that set a wording reads the core's again.
afterEach(() => setWording(DEFAULT_WORDING));

/**
 * Draws a page with these pieces in place of the core's, and hands back what was drawn. A fold on
 * the page is closed, as a visitor finds it.
 */
export async function showWith(pieces: Partial<Wording>, page: WordingPage): Promise<HTMLElement> {
  setWording({ ...DEFAULT_WORDING, ...pieces });
  const { container } = render(
    <AuthContext.Provider value={SIGNED_OUT}>
      <MemoryRouter initialEntries={[page]}>
        <Routes>
          <Route path="/" element={<Landing events={null} />} />
          <Route path="/about" element={<About />} />
          <Route path="/rules" element={<Rules />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/faq" element={<Faq />} />
          <Route path="/sign-in" element={<SignIn signIn={SIGN_IN} />} />
          <Route path="/tick" element={<Agreement checked={false} onChange={() => undefined} problem />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
  // The homepage reads its meetups, and the sign-in screen asks whether Google is on, once drawn.
  await act(() => Promise.resolve());
  return container;
}
