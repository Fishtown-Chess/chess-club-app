// The demo's pretend Auth server (see demo.ts): sign-in links and codes that are never sent, and
// a Google that always comes back with a first sign-up.
import { SignInError, type SessionSource, type SignInMethods } from "../auth/auth";
import { PEOPLE } from "./personas";
import type { DemoStore } from "./store";

/** Six digits, as in a real sign-in email. Not a secret: the demo bar shows it. */
const madeUpCode = () => String(Math.floor(Math.random() * 1_000_000)).padStart(6, "0");

export function demoAuth(store: DemoStore) {
  const { pause, delayMs } = store;

  const source: SessionSource = {
    // Read when the promise settles, not when it is made, so it never reports an older session.
    load: () => Promise.resolve().then(() => store.session()),
    subscribe(onChange) {
      store.sessionListeners.add(onChange);
      return () => store.sessionListeners.delete(onChange);
    },
    refresh: () => Promise.resolve(store.session()),
    signOut() {
      store.change({ signedInAs: null }, true);
      return Promise.resolve();
    },
  };

  /** A first sign-in by email: a new account on the made-up name, asked to choose their own. */
  function signInByEmail(email: string) {
    const { id } = PEOPLE.new;
    const profiles = { ...store.state.profiles };
    delete profiles[id];
    store.change(
      {
        signedInAs: "new",
        linkWaitingFor: null,
        codeWaiting: null,
        profiles,
        emails: { ...store.state.emails, [id]: email },
        agreements: newAccount(id),
      },
      true,
    );
  }

  /** A new account has agreed to nothing yet. */
  function newAccount(id: string) {
    const agreements = { ...store.state.agreements };
    delete agreements[id];
    return agreements;
  }

  const signIn: SignInMethods = {
    async sendMagicLink(email) {
      await pause(delayMs);
      // No email is sent. The demo bar offers to "open the link", and shows the code, instead.
      // A new email's code replaces the last one, as on the Auth server.
      store.change({ linkWaitingFor: email, codeWaiting: madeUpCode() }, false);
    },
    async verifyEmailCode(email, code) {
      await pause(delayMs);
      // The Auth server answers a wrong code and an expired one alike; so does the demo.
      if (email !== store.state.linkWaitingFor || code !== store.state.codeWaiting) {
        throw new SignInError("wrong-code");
      }
      signInByEmail(email);
    },
    googleAvailable: () => Promise.resolve(store.state.googleOn),
    async signInWithGoogle() {
      await pause(delayMs);
      if (!store.state.googleOn) throw new SignInError("failed");
      // The real thing leaves for Google and comes back signed in, with a name from Google. Here
      // it is always a first sign-up: a new account, asked to check that name.
      const profiles = { ...store.state.profiles };
      delete profiles[PEOPLE.google.id];
      store.change(
        { signedInAs: "google", linkWaitingFor: null, codeWaiting: null, profiles, agreements: newAccount(PEOPLE.google.id) },
        true,
      );
    },
  };

  return { source, signIn, signInByEmail };
}
