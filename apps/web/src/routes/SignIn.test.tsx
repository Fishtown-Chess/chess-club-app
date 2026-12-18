import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { AuthContext, SignInError, type AuthState, type SignInMethods, type SignInProblem } from "../auth/auth";
import type { ReturnError } from "../auth/return-error";
import { rememberSentEmail, SENT_EMAIL_KEPT_MS } from "../auth/this-tab";
import { DEFAULT_WORDING } from "../wording/defaults";
import { setWording } from "../wording/wording";
import { CODE_LIFETIME_MS, SignIn } from "./SignIn";

// Every test starts in a tab that is waiting on no email.
beforeEach(() => window.sessionStorage.clear());
afterEach(() => vi.restoreAllMocks());

/** A promise the test settles by hand, to look at the screen while a request is in flight. */
function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fakeSignIn(google: boolean | Promise<boolean> = false) {
  const link = deferred();
  const leaving = deferred();
  const code = deferred();
  const methods = {
    sendMagicLink: vi.fn<SignInMethods["sendMagicLink"]>(() => link.promise),
    verifyEmailCode: vi.fn<SignInMethods["verifyEmailCode"]>(() => code.promise),
    googleAvailable: vi.fn<SignInMethods["googleAvailable"]>(() => Promise.resolve(google)),
    signInWithGoogle: vi.fn<SignInMethods["signInWithGoogle"]>(() => leaving.promise),
  };
  return { methods, link, leaving, code };
}

const settle = (run: () => void = () => {}) => act(() => Promise.resolve().then(run));

/**
 * What the screen sits inside: the router, and the session, which for this screen is always
 * signed out. A test may say how the visitor came to be: nothing for someone who arrived so.
 */
function inApp(state: AuthState = { status: "signed-out" }) {
  const auth = { state, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() };
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <MemoryRouter>
        <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>
      </MemoryRouter>
    );
  };
}

/** Renders the screen and waits for the answer about Google, as a player's browser would. */
async function show(options: { google?: boolean; returnError?: ReturnError; now?: () => number; state?: AuthState } = {}) {
  const fake = fakeSignIn(options.google ?? false);
  const view = render(
    <SignIn signIn={fake.methods} returnError={options.returnError ?? null} now={options.now ?? Date.now} />,
    { wrapper: inApp(options.state) },
  );
  await settle();
  return { ...fake, view };
}

const emailField = () => screen.getByLabelText<HTMLInputElement>("Email");
// The button that asks for the sign-in email, which carries a code and a link.
const linkButton = () => screen.getByRole<HTMLButtonElement>("button", { name: /Email me a code|Sending/ });
const googleButton = () => screen.getByRole<HTMLButtonElement>("button", { name: /Continue with Google|Going to Google/ });
const queryGoogle = () => screen.queryByRole("button", { name: /Google/ });
const typeEmail = (value: string) => fireEvent.change(emailField(), { target: { value } });

async function sendLinkTo(address: string, options: { google?: boolean; now?: () => number } = {}) {
  const fake = await show(options);
  typeEmail(address);
  fireEvent.click(linkButton());
  return fake;
}

describe("sign-in form", () => {
  it("offers a sign-in email, and says it holds a code and a link", async () => {
    await show();
    expect(screen.getByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByText("No password to remember. We'll email you a code and a link.")).toBeInTheDocument();
    // Named for the code, as "Send a new code" is on the next screen.
    expect(linkButton()).toHaveTextContent("Email me a code");
    expect(linkButton()).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("sets the email field up for a phone keyboard and autofill", async () => {
    await show();
    expect(emailField()).toHaveAttribute("type", "email");
    expect(emailField()).toHaveAttribute("inputmode", "email");
    expect(emailField()).toHaveAttribute("autocomplete", "email");
    expect(emailField()).toHaveAttribute("autocapitalize", "none");
  });

  it.each(["", "   ", "sam", "sam@", "sam@example", "sam smith@example.com"])(
    "does not send a link to %j, and says why",
    async (value) => {
      const fake = await show();
      typeEmail(value);
      fireEvent.click(linkButton());
      expect(screen.getByRole("alert")).toHaveTextContent("That doesn't look like an email address.");
      expect(emailField()).toBeInvalid();
      expect(emailField()).toHaveFocus();
      expect(fake.methods.sendMagicLink).not.toHaveBeenCalled();
    },
  );

  it("sends the trimmed address and shows it is working", async () => {
    const fake = await sendLinkTo("  sam@example.com ", { google: true });
    expect(fake.methods.sendMagicLink).toHaveBeenCalledExactlyOnceWith("sam@example.com");
    expect(linkButton()).toHaveTextContent("Sending");
    expect(linkButton()).toBeDisabled();
    expect(googleButton()).toBeDisabled();
  });

  it("sends once however many times the button is pressed", async () => {
    const fake = await sendLinkTo("sam@example.com");
    fireEvent.submit(emailField().form!);
    fireEvent.submit(emailField().form!);
    expect(fake.methods.sendMagicLink).toHaveBeenCalledOnce();
  });

  it("says to check email, with the address, once the link is on its way", async () => {
    const fake = await sendLinkTo("sam@example.com");
    await settle(fake.link.resolve);
    const heading = screen.getByRole("heading", { level: 1, name: "Check your email" });
    expect(heading).toHaveFocus();
    expect(screen.getByText("sam@example.com")).toBeInTheDocument();
    expect(screen.getByText("Not in your inbox? Check your junk or spam folder.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Email")).toBeNull();
  });

  it("asks for the code from the email as well as offering the link", async () => {
    const fake = await sendLinkTo("sam@example.com");
    await settle(fake.link.resolve);
    expect(screen.getByText(/Type the code from it here, or open its link on this device/)).toBeInTheDocument();
    expect(codeField()).toHaveValue("");
    expect(signInButton()).toBeEnabled();
  });

  it("makes Sign in the only boxed button on Check your email, with the two ways out quiet under it", async () => {
    const fake = await sendLinkTo("sam@example.com");
    await settle(fake.link.resolve);
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual(["Sign in", "Send a new code", "Use a different email"]);
    expect(signInButton()).toHaveClass("button", "button-primary");
    for (const quiet of buttons.slice(1)) {
      expect(quiet).toHaveClass("button", "button-quiet");
      expect(quiet).not.toHaveClass("button-primary");
    }
  });

  it("goes back to the form with the address still filled in", async () => {
    const fake = await sendLinkTo("sam@exmaple.com");
    await settle(fake.link.resolve);
    fireEvent.click(screen.getByRole("button", { name: "Use a different email" }));
    expect(emailField()).toHaveValue("sam@exmaple.com");
    expect(linkButton()).toBeEnabled();
  });

  it.each<[SignInProblem, string]>([
    ["rate-limited", "That's a lot of emails. Wait a minute, then try again."],
    ["bot-check", "We couldn't check that a person is asking. Reload the page and try again."],
    ["invalid-email", "That doesn't look like an email address."],
    ["failed", "That didn't work. Check your connection and try again."],
  ])("explains a %s link and lets the player try again", async (problem, sentence) => {
    const fake = await sendLinkTo("sam@example.com", { google: true });
    await settle(() => fake.link.reject(new SignInError(problem)));
    expect(screen.getByRole("alert")).toHaveTextContent(sentence);
    expect(emailField()).toHaveValue("sam@example.com");
    expect(linkButton()).toBeEnabled();
    expect(googleButton()).toBeEnabled();
  });

  it("treats an unexpected error as a plain failure", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const fake = await sendLinkTo("sam@example.com");
    await settle(() => fake.link.reject(new TypeError("Failed to fetch")));
    expect(screen.getByRole("alert")).toHaveTextContent("That didn't work. Check your connection and try again.");
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it("clears the last problem when the player tries again", async () => {
    const fake = await sendLinkTo("sam@example.com");
    await settle(() => fake.link.reject(new SignInError("failed")));
    fireEvent.click(linkButton());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(fake.methods.sendMagicLink).toHaveBeenCalledTimes(2);
  });
});

const codeField = () => screen.getByLabelText<HTMLInputElement>("Code from the email");
const signInButton = () => screen.getByRole<HTMLButtonElement>("button", { name: /^(Sign in|Signing in)$/ });
const resendButton = () => screen.getByRole<HTMLButtonElement>("button", { name: /Send a new code|Sending/ });
const typeCode = (value: string) => fireEvent.change(codeField(), { target: { value } });

/** Asks for a link, lets it arrive, and leaves the player on "Check your email". */
async function waitForCode(options: { now?: () => number } = {}) {
  const fake = await sendLinkTo("sam@example.com", options);
  await settle(fake.link.resolve);
  fake.methods.sendMagicLink.mockClear();
  return fake;
}

describe("the code from the email", () => {
  it("sets the field up for a number keypad and one-tap fill from the email", async () => {
    await waitForCode();
    expect(codeField()).toHaveAttribute("inputmode", "numeric");
    expect(codeField()).toHaveAttribute("autocomplete", "one-time-code");
    expect(codeField()).toHaveAttribute("pattern", "[0-9]*");
    expect(codeField()).toHaveAttribute("type", "text");
  });

  it.each([
    ["123456", "123456"],
    ["123 456", "123456"],
    ["Code: 123456", "123456"],
    ["1234567", "123456"],
    ["12ab", "12"],
  ])("keeps only the digits of %j", async (typed, kept) => {
    await waitForCode();
    typeCode(typed);
    expect(codeField()).toHaveValue(kept);
  });

  it("checks the code for the address it was sent to and stays busy while this browser signs in", async () => {
    const fake = await waitForCode();
    typeCode("123456");
    fireEvent.click(signInButton());
    expect(fake.methods.verifyEmailCode).toHaveBeenCalledExactlyOnceWith("sam@example.com", "123456");
    expect(signInButton()).toHaveTextContent("Signing in");
    expect(signInButton()).toBeDisabled();
    expect(resendButton()).toBeDisabled();
    // Signed in: the session source takes it from here and the app leaves this page.
    await settle(fake.code.resolve);
    expect(signInButton()).toBeDisabled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("checks once however many times the button is pressed", async () => {
    const fake = await waitForCode();
    typeCode("123456");
    fireEvent.submit(codeField().form!);
    fireEvent.submit(codeField().form!);
    expect(fake.methods.verifyEmailCode).toHaveBeenCalledOnce();
  });

  it.each(["", "12345"])("does not send %j, and says what the code looks like", async (value) => {
    const fake = await waitForCode();
    typeCode(value);
    fireEvent.click(signInButton());
    expect(screen.getByRole("alert")).toHaveTextContent("The code is the six numbers in the email.");
    expect(codeField()).toBeInvalid();
    expect(codeField()).toHaveFocus();
    expect(fake.methods.verifyEmailCode).not.toHaveBeenCalled();
  });

  it("says a code that doesn't match, and lets the player fix it", async () => {
    const fake = await waitForCode();
    typeCode("123465");
    fireEvent.click(signInButton());
    await settle(() => fake.code.reject(new SignInError("wrong-code")));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "That code doesn't match. Check it's from the newest email, then try again.",
    );
    expect(codeField()).toBeInvalid();
    expect(codeField()).toHaveValue("123465");
    expect(codeField()).toHaveFocus();
    expect(signInButton()).toBeEnabled();
  });

  it("says a code has expired when the server turns it down 15 minutes or more after it was sent", async () => {
    let clock = 1_000_000;
    const fake = await waitForCode({ now: () => clock });
    clock += CODE_LIFETIME_MS;
    typeCode("123456");
    fireEvent.click(signInButton());
    await settle(() => fake.code.reject(new SignInError("wrong-code")));
    expect(screen.getByRole("alert")).toHaveTextContent("That code has expired. Send a new one.");
  });

  it.each<[SignInProblem, string]>([
    ["too-many-tries", "That's a lot of tries. Wait a few minutes, then try again."],
    ["failed", "That didn't work. Check your connection and try again."],
  ])("explains a %s code", async (problem, sentence) => {
    const fake = await waitForCode();
    typeCode("123456");
    fireEvent.click(signInButton());
    await settle(() => fake.code.reject(new SignInError(problem)));
    expect(screen.getByRole("alert")).toHaveTextContent(sentence);
    expect(codeField()).not.toBeInvalid();
    expect(signInButton()).toBeEnabled();
  });

  it("sends a new email to the same address, and says to use the new code", async () => {
    const fake = await waitForCode();
    typeCode("111111");
    fake.link = deferred();
    fake.methods.sendMagicLink.mockImplementation(() => fake.link.promise);
    fireEvent.click(resendButton());
    expect(fake.methods.sendMagicLink).toHaveBeenCalledExactlyOnceWith("sam@example.com");
    expect(resendButton()).toHaveTextContent("Sending");
    expect(signInButton()).toBeDisabled();
    await settle(fake.link.resolve);
    expect(screen.getByRole("status")).toHaveTextContent("We sent a new email. Use the code in that one.");
    expect(codeField()).toHaveValue("");
    expect(resendButton()).toBeEnabled();
  });

  it("counts the 15 minutes from the newest email, not the first", async () => {
    let clock = 1_000_000;
    const fake = await waitForCode({ now: () => clock });
    clock += CODE_LIFETIME_MS - 1000;
    fireEvent.click(resendButton());
    await settle(fake.link.resolve);
    clock += 2000;
    typeCode("123456");
    fireEvent.click(signInButton());
    await settle(() => fake.code.reject(new SignInError("wrong-code")));
    expect(screen.getByRole("alert")).toHaveTextContent("That code doesn't match.");
  });

  it("says when a new email can't be sent yet", async () => {
    const fake = await waitForCode();
    fake.methods.sendMagicLink.mockRejectedValue(new SignInError("rate-limited"));
    fireEvent.click(resendButton());
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("That's a lot of emails. Wait a minute, then try again.");
    expect(screen.queryByRole("status")).toBeNull();
    expect(resendButton()).toBeEnabled();
  });

  // The hosted Auth server sends an address one email a minute and refuses a tap sooner. No new
  // email went, so the code in the last one is still the one that works, until its 15 minutes end.
  it("goes on counting from the email that went when a new one is refused", async () => {
    let clock = 1_000_000;
    const fake = await waitForCode({ now: () => clock });
    clock += CODE_LIFETIME_MS - 30_000;
    fake.methods.sendMagicLink.mockRejectedValue(new SignInError("rate-limited"));
    fireEvent.click(resendButton());
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("That's a lot of emails. Wait a minute, then try again.");
    clock += 30_000;
    typeCode("123456");
    fireEvent.click(signInButton());
    await settle(() => fake.code.reject(new SignInError("wrong-code")));
    expect(screen.getByRole("alert")).toHaveTextContent("That code has expired. Send a new one.");
  });
});

// A phone often discards the tab while the player is in their mail app, and loads the page again
// when they come back. The tab's storage is kept, so the screen comes back where it was.
describe("coming back to the tab after a reload", () => {
  const checkYourEmail = () => screen.queryByRole("heading", { level: 1, name: "Check your email" });

  /** Asks for the email, then loads the page again: a new screen over the same tab's storage. */
  async function reloadWhileWaiting(options: { now?: () => number } = {}) {
    const before = await waitForCode(options);
    before.view.unmount();
    return show(options);
  }

  it("comes back to Check your email, for the same address, without asking for another email", async () => {
    const fake = await reloadWhileWaiting();
    expect(checkYourEmail()).toHaveFocus();
    expect(screen.getByText("sam@example.com")).toBeInTheDocument();
    expect(screen.queryByLabelText("Email")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(fake.methods.sendMagicLink).not.toHaveBeenCalled();
    // The code the player went to read is still the newest, and signs in.
    typeCode("123456");
    fireEvent.click(signInButton());
    expect(fake.methods.verifyEmailCode).toHaveBeenCalledExactlyOnceWith("sam@example.com", "123456");
  });

  it("says the code has expired when the email is 15 minutes old, and a new email clears that", async () => {
    let clock = 1_000_000;
    const before = await waitForCode({ now: () => clock });
    before.view.unmount();
    clock += CODE_LIFETIME_MS;
    const fake = await show({ now: () => clock });
    expect(checkYourEmail()).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "That email is more than 15 minutes old, so its code has expired. Send a new one.",
    );
    fireEvent.click(resendButton());
    await settle(fake.link.resolve);
    expect(fake.methods.sendMagicLink).toHaveBeenCalledExactlyOnceWith("sam@example.com");
    expect(screen.getByRole("status")).toHaveTextContent("We sent a new email. Use the code in that one.");
  });

  it("says it once: under the field, when the server has turned the old code down", async () => {
    let clock = 1_000_000;
    const before = await waitForCode({ now: () => clock });
    before.view.unmount();
    clock += CODE_LIFETIME_MS;
    const fake = await show({ now: () => clock });
    typeCode("123456");
    fireEvent.click(signInButton());
    await settle(() => fake.code.reject(new SignInError("wrong-code")));
    expect(screen.getByRole("alert")).toHaveTextContent("That code has expired. Send a new one.");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("counts the 15 minutes from the newest email, across the reload", async () => {
    let clock = 1_000_000;
    const before = await waitForCode({ now: () => clock });
    clock += CODE_LIFETIME_MS - 1000;
    fireEvent.click(resendButton());
    await settle(before.link.resolve);
    before.view.unmount();
    clock += 2000;
    const fake = await show({ now: () => clock });
    expect(checkYourEmail()).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
    typeCode("123456");
    fireEvent.click(signInButton());
    await settle(() => fake.code.reject(new SignInError("wrong-code")));
    expect(screen.getByRole("alert")).toHaveTextContent("That code doesn't match.");
  });

  it("starts again at the empty form once the email is from another evening", async () => {
    let clock = 1_000_000;
    const before = await waitForCode({ now: () => clock });
    before.view.unmount();
    clock += SENT_EMAIL_KEPT_MS;
    await show({ now: () => clock });
    expect(checkYourEmail()).toBeNull();
    expect(emailField()).toHaveValue("");
  });

  it("forgets the email when the player chooses a different address", async () => {
    const before = await waitForCode();
    fireEvent.click(screen.getByRole("button", { name: "Use a different email" }));
    before.view.unmount();
    await show();
    expect(checkYourEmail()).toBeNull();
    expect(emailField()).toHaveValue("");
  });

  it("shows the form, with the reason and the address, when the email's link came back with an error", async () => {
    const before = await waitForCode();
    before.view.unmount();
    // The link was opened in this tab and refused: its email is used up, and so is its code.
    const back = await show({ returnError: "link-expired" });
    expect(checkYourEmail()).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("That link has expired or was already used. Ask for a new one.");
    expect(emailField()).toHaveValue("sam@example.com");
    // And the tab is no longer waiting on it.
    back.view.unmount();
    await show();
    expect(checkYourEmail()).toBeNull();
    expect(emailField()).toHaveValue("");
  });

  it("keeps Check your email when the browser's back button restores the page", async () => {
    await waitForCode();
    const restored = new Event("pageshow");
    Object.defineProperty(restored, "persisted", { value: true });
    act(() => void window.dispatchEvent(restored));
    expect(checkYourEmail()).toBeInTheDocument();
    expect(screen.getByText("sam@example.com")).toBeInTheDocument();
  });

  it("works as before in a browser that refuses storage: the step is lost on a reload, and nothing breaks", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    });
    const before = await waitForCode();
    expect(checkYourEmail()).toBeInTheDocument();
    before.view.unmount();
    await show();
    expect(checkYourEmail()).toBeNull();
    expect(linkButton()).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("still says sign-in opens soon in a build with no backend, whatever the tab remembers", () => {
    rememberSentEmail({ email: "sam@example.com", sentAt: Date.now() });
    render(<SignIn signIn={null} />, { wrapper: inApp() });
    expect(screen.getByText("Sign-in opens soon.")).toBeInTheDocument();
    expect(checkYourEmail()).toBeNull();
    expect(screen.queryByText("sam@example.com")).toBeNull();
  });
});

describe("Google", () => {
  it("is not on the screen while Google is switched off", async () => {
    const fake = await show({ google: false });
    expect(fake.methods.googleAvailable).toHaveBeenCalledOnce();
    expect(queryGoogle()).toBeNull();
    expect(screen.queryByText("or")).toBeNull();
    expect(document.body).not.toHaveTextContent(/google/i);
  });

  it("is not on the screen before the answer arrives", () => {
    const answer = deferred<boolean>();
    render(<SignIn signIn={fakeSignIn(answer.promise).methods} />, { wrapper: inApp() });
    expect(queryGoogle()).toBeNull();
    expect(linkButton()).toBeEnabled();
  });

  it("appears under the email form once Google is switched on", async () => {
    const answer = deferred<boolean>();
    render(<SignIn signIn={fakeSignIn(answer.promise).methods} />, { wrapper: inApp() });
    await settle(() => answer.resolve(true));
    expect(googleButton()).toBeEnabled();
    expect(screen.getByText("or")).toBeInTheDocument();
    // Below the form: arriving late must not move the email field.
    expect(linkButton().compareDocumentPosition(googleButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("starts Google and keeps the buttons busy while the page leaves", async () => {
    const fake = await show({ google: true });
    fireEvent.click(googleButton());
    expect(fake.methods.signInWithGoogle).toHaveBeenCalledOnce();
    expect(googleButton()).toHaveTextContent("Going to Google");
    await settle(fake.leaving.resolve);
    expect(googleButton()).toBeDisabled();
    expect(linkButton()).toBeDisabled();
  });

  it("gives the buttons back when the browser's back button restores the page", async () => {
    const fake = await show({ google: true });
    fireEvent.click(googleButton());
    await settle(fake.leaving.resolve);
    const restored = new Event("pageshow");
    Object.defineProperty(restored, "persisted", { value: true });
    act(() => void window.dispatchEvent(restored));
    expect(googleButton()).toBeEnabled();
    expect(googleButton()).toHaveTextContent("Continue with Google");
  });

  it("explains a failure to reach Google", async () => {
    const fake = await show({ google: true });
    fireEvent.click(googleButton());
    await settle(() => fake.leaving.reject(new SignInError("failed")));
    expect(screen.getByRole("alert")).toHaveTextContent("That didn't work. Check your connection and try again.");
    expect(googleButton()).toBeEnabled();
    expect(linkButton()).toBeEnabled();
  });
});

describe("coming back from a link or Google", () => {
  it("says a used or expired link needs replacing", async () => {
    await show({ returnError: "link-expired" });
    expect(screen.getByRole("status")).toHaveTextContent(
      "That link has expired or was already used. Ask for a new one.",
    );
  });

  it("says when sign-in did not finish", async () => {
    await show({ returnError: "failed" });
    expect(screen.getByRole("status")).toHaveTextContent("Sign-in didn't finish. Try again.");
  });

  it("drops the notice once the player tries again", async () => {
    await show({ returnError: "link-expired" });
    typeEmail("sam@example.com");
    fireEvent.click(linkButton());
    expect(screen.queryByRole("status")).toBeNull();
  });
});

// A session can stop without the player asking: it expires and cannot be renewed, or it is ended
// somewhere else. They land here, and the screen says why.
describe("a session that ended by itself", () => {
  const ENDED = "You were signed out. Sign in again.";

  it("says the player was signed out and needs to sign in again", async () => {
    await show({ state: { status: "signed-out", why: "ended" } });
    expect(screen.getByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(ENDED);
    expect(linkButton()).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each<[string, AuthState]>([
    ["a visitor who arrived signed out", { status: "signed-out" }],
    ["a player who tapped Sign out", { status: "signed-out", why: "left" }],
  ])("says nothing of the kind to %s", async (_who, state) => {
    await show({ state });
    expect(screen.queryByText(ENDED)).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("drops the line once the player asks for the email", async () => {
    const fake = await show({ state: { status: "signed-out", why: "ended" } });
    typeEmail("sam@example.com");
    fireEvent.click(linkButton());
    expect(screen.queryByText(ENDED)).toBeNull();
    await settle(fake.link.resolve);
    expect(screen.getByRole("heading", { level: 1, name: "Check your email" })).toBeInTheDocument();
    expect(screen.queryByText(ENDED)).toBeNull();
  });

  it("gives the link's own reason when there is one: that is the newer news", async () => {
    await show({ state: { status: "signed-out", why: "ended" }, returnError: "link-expired" });
    expect(screen.getByRole("status")).toHaveTextContent("That link has expired or was already used. Ask for a new one.");
    expect(screen.queryByText(ENDED)).toBeNull();
  });

  it("is said in the club's voice", async () => {
    await show({ state: { status: "signed-out", why: "ended" } });
    expect(document.body.textContent).not.toMatch(/[!—–]|\p{Extended_Pictographic}/u);
  });
});

describe("a build with no backend", () => {
  it("says sign-in opens soon and offers nothing to press", () => {
    render(<SignIn signIn={null} />, { wrapper: inApp() });
    expect(screen.getByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByText("Sign-in opens soon.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe("the club's voice", () => {
  // design/design-system/README.md: plain words, no exclamation marks, no em dashes, no emoji.
  const offVoice = /[!—–]|\p{Extended_Pictographic}/u;

  it("holds on every state of the screen", async () => {
    const seen: string[] = [];
    const look = () => seen.push(document.body.textContent ?? "");

    const expired = await show({ returnError: "link-expired" });
    look();
    fireEvent.click(linkButton()); // invalid email
    look();
    expired.view.unmount();

    const unfinished = await show({ returnError: "failed", google: true });
    look();
    unfinished.view.unmount();

    for (const problem of ["rate-limited", "failed"] as const) {
      const fake = await show({ google: true });
      fireEvent.click(googleButton());
      look(); // going to Google
      await settle(() => fake.leaving.reject(new SignInError(problem)));
      look();
      fake.view.unmount();
    }

    const fake = await sendLinkTo("sam@example.com");
    look(); // sending
    await settle(fake.link.resolve);
    look(); // check your email
    fireEvent.click(signInButton());
    look(); // not a code
    typeCode("123456");
    fireEvent.click(signInButton());
    look(); // signing in
    await settle(() => fake.code.reject(new SignInError("wrong-code")));
    look();
    for (const problem of ["too-many-tries", "failed"] as const) {
      fake.methods.verifyEmailCode.mockRejectedValueOnce(new SignInError(problem));
      fireEvent.click(signInButton());
      await settle();
      look();
    }
    fake.methods.sendMagicLink.mockResolvedValue();
    fireEvent.click(resendButton());
    look(); // sending a new code
    await settle();
    look(); // sent a new code
    fake.view.unmount();
    window.sessionStorage.clear();

    let clock = 0;
    const late = await waitForCode({ now: () => clock });
    clock = CODE_LIFETIME_MS;
    typeCode("123456");
    look(); // the email is too old
    fireEvent.click(signInButton());
    await settle(() => late.code.reject(new SignInError("wrong-code")));
    look(); // expired

    expect(seen.length).toBeGreaterThan(16);
    for (const text of seen) expect(text).not.toMatch(offVoice);
  });
});

describe("what we keep about you", () => {
  it("is linked from the sign-in screen", async () => {
    await show();
    expect(screen.getByRole("link", { name: "What we keep about you" })).toHaveAttribute("href", "/privacy");
  });
});

// What a newcomer at the door is signing up to, in one line and two pages.
describe("the club, and its rules and terms", () => {
  afterEach(() => setWording(DEFAULT_WORDING));

  it("says the club's one line under the form, when the club wrote one", async () => {
    setWording({ ...DEFAULT_WORDING, landing: { ...DEFAULT_WORDING.landing, signIn: "Tuesdays, upstairs. Bring a clock." } });
    await show();
    const line = screen.getByText("Tuesdays, upstairs. Bring a clock.");
    expect(line).toHaveClass("small");
    expect(linkButton().compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("goes from the form's note straight to the club's pages when it did not", async () => {
    await show();
    expect(screen.getByText(/^First time\? Same steps\./).nextElementSibling).toBe(document.querySelector(".club-pages"));
  });

  it("links to how we play and the terms of use", async () => {
    await show();
    expect(screen.getByRole("link", { name: "How we play" })).toHaveAttribute("href", "/rules");
    expect(screen.getByRole("link", { name: "Terms of use" })).toHaveAttribute("href", "/terms");
  });

  it("links to how to volunteer or host a night, on How we play", async () => {
    await show();
    expect(screen.getByRole("link", { name: "Volunteer or host a meetup" })).toHaveAttribute("href", "/rules#help-or-host");
  });
});

// The bot check's widget has a place on the form only in a build that has the check.
describe("the bot check's place on the sign-in screen", () => {
  it("is not drawn when the check is off", async () => {
    const { view } = await show();
    expect(view.container.querySelector(".bot-check")).toBeNull();
  });

  it("is handed to the bot check when it is on, on the form and again on the code step", async () => {
    const fake = fakeSignIn(false);
    const slot = vi.fn<(element: HTMLElement | null) => void>();
    const view = render(<SignIn signIn={{ ...fake.methods, botCheckSlot: slot }} returnError={null} now={Date.now} />, { wrapper: inApp() });
    await settle();
    const place = view.container.querySelector(".bot-check");
    expect(place).not.toBeNull();
    expect(slot).toHaveBeenCalledWith(place);
  });
});

