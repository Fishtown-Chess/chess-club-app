import { act, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { useAuth, type Session, type SessionSource } from "./auth";
import { AuthProvider, REFRESH_AFTER_MS } from "./session";
import { rememberSentEmail, sentEmail } from "./this-tab";

const player: Session = { user: { id: "u1", email: "sam@example.com" }, profile: { displayName: "Sam", confirmed: true }, roles: ["player"] };
const promoted: Session = { ...player, roles: ["organizer"] };

function fakeSource(initial: Session | null) {
  const source = {
    load: vi.fn<SessionSource["load"]>(() => Promise.resolve(initial)),
    subscribe: vi.fn<SessionSource["subscribe"]>(() => () => {}),
    refresh: vi.fn<SessionSource["refresh"]>(() => Promise.resolve(initial)),
    signOut: vi.fn<SessionSource["signOut"]>(() => Promise.resolve()),
  };
  return source;
}

let auth: ReturnType<typeof useAuth>;
function Probe() {
  const value = useAuth();
  // Hand the context to the test, after render, so the test can call refresh() itself.
  useEffect(() => {
    auth = value;
  });
  const { state } = value;
  return (
    <output>
      {state.status === "signed-in"
        ? `${state.session.profile?.displayName} ${state.session.roles.join()}`
        : state.status}
    </output>
  );
}

async function mount(source: SessionSource) {
  render(
    <AuthProvider source={source}>
      <Probe />
    </AuthProvider>,
  );
  await act(() => Promise.resolve());
}

const shown = () => screen.getByRole("status").textContent;
const wake = () => act(() => void document.dispatchEvent(new Event("visibilitychange")));
const settle = () => act(() => Promise.resolve());

describe("AuthProvider at the start", () => {
  it("keeps a sign-in that is reported before the first read comes back", async () => {
    let finishLoad!: (session: Session | null) => void;
    let report!: (session: Session | null) => void;
    const source: SessionSource = {
      load: () => new Promise((resolve) => (finishLoad = resolve)),
      subscribe: (onChange) => {
        report = onChange;
        return () => {};
      },
      refresh: () => Promise.resolve(null),
      signOut: () => Promise.resolve(),
    };
    await mount(source);
    expect(shown()).toBe("loading");

    act(() => report(promoted));
    expect(shown()).toBe("Sam organizer");

    // The first read was started while nobody was signed in, and only now answers.
    await act(async () => {
      finishLoad(null);
      await Promise.resolve();
    });
    expect(shown()).toBe("Sam organizer");
  });
});

describe("AuthProvider and how someone came to be signed out", () => {
  /** A source the test reports sign-ins and sign-outs through, as the Auth client does. */
  function reporting(initial: Session | null) {
    let listener!: Parameters<SessionSource["subscribe"]>[0];
    const source: SessionSource = {
      ...fakeSource(initial),
      subscribe: (onChange) => {
        listener = onChange;
        return () => {};
      },
    };
    return { source, report: (...told: Parameters<typeof listener>) => act(() => listener(...told)) };
  }

  it("says nothing more of a visitor who arrived signed out", async () => {
    const { source, report } = reporting(null);
    await mount(source);
    expect(auth.state).toEqual({ status: "signed-out" });
    // Hearing it again changes nothing.
    report(null);
    expect(auth.state).toEqual({ status: "signed-out" });
  });

  it("says someone who was signed in on this page and signed out has left", async () => {
    const { source, report } = reporting(player);
    await mount(source);
    report(null);
    expect(auth.state).toEqual({ status: "signed-out", why: "left" });
    // The Auth client can report one sign-out twice: it is still the same one.
    report(null);
    expect(auth.state).toEqual({ status: "signed-out", why: "left" });
    // Signing in again starts afresh.
    report(player);
    expect(shown()).toBe("Sam player");
  });

  it("says a session that stopped without their asking ended", async () => {
    const { source, report } = reporting(player);
    await mount(source);
    // The source says so: the session expired, or was ended somewhere else.
    report(null, true);
    expect(auth.state).toEqual({ status: "signed-out", why: "ended" });
    report(null, true);
    expect(auth.state).toEqual({ status: "signed-out", why: "ended" });
  });

  it("says so too when the stored session is found gone as the page loads", async () => {
    let finishLoad!: (session: Session | null) => void;
    const { source, report } = reporting(null);
    await mount({ ...source, load: () => new Promise((resolve) => (finishLoad = resolve)) });
    expect(shown()).toBe("loading");
    report(null, true);
    expect(auth.state).toEqual({ status: "signed-out", why: "ended" });
    // The first read then finds nobody, which is not news.
    await act(async () => {
      finishLoad(null);
      await Promise.resolve();
    });
    expect(auth.state).toEqual({ status: "signed-out", why: "ended" });
  });

  it("does not call a sign-out the player asked for an ending, whatever is heard after it", async () => {
    const { source, report } = reporting(player);
    await mount(source);
    report(null);
    report(null, true);
    expect(auth.state).toEqual({ status: "signed-out", why: "left" });
  });
});

describe("AuthProvider refresh", () => {
  it("reads the player again and shows what changed", async () => {
    const source = fakeSource(player);
    await mount(source);
    expect(shown()).toBe("Sam player");

    source.refresh.mockResolvedValue({ ...player, profile: { displayName: "Samira", confirmed: true } });
    await act(() => auth.refresh());
    expect(shown()).toBe("Samira player");
  });

  it("signs the screen out when the session has gone", async () => {
    const source = fakeSource(player);
    await mount(source);
    source.refresh.mockResolvedValue(null);
    await act(() => auth.refresh());
    expect(shown()).toBe("signed-out");
    // Nobody asked for that: the session ended by itself, and the sign-in screen says so.
    expect(auth.state).toEqual({ status: "signed-out", why: "ended" });
  });

  it("rejects and keeps the session when the read fails", async () => {
    const source = fakeSource(player);
    await mount(source);
    source.refresh.mockRejectedValue(new Error("offline"));
    await expect(act(() => auth.refresh())).rejects.toThrow("offline");
    expect(shown()).toBe("Sam player");
  });
});

describe("AuthProvider when the player comes back to the app", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("picks up a role an admin changed meanwhile", async () => {
    const source = fakeSource(player);
    await mount(source);
    source.refresh.mockResolvedValue(promoted);

    vi.advanceTimersByTime(REFRESH_AFTER_MS + 1);
    wake();
    await settle();

    expect(source.refresh).toHaveBeenCalledOnce();
    expect(shown()).toBe("Sam organizer");
  });

  it("does not ask again within half a minute of the last read", async () => {
    const source = fakeSource(player);
    await mount(source);
    vi.advanceTimersByTime(REFRESH_AFTER_MS - 1000);
    wake();
    await settle();
    expect(source.refresh).not.toHaveBeenCalled();

    vi.advanceTimersByTime(2000);
    wake();
    wake();
    await settle();
    expect(source.refresh).toHaveBeenCalledOnce();
  });

  it("does nothing while the app is hidden", async () => {
    const source = fakeSource(player);
    await mount(source);
    vi.advanceTimersByTime(REFRESH_AFTER_MS + 1);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    wake();
    await settle();
    expect(source.refresh).not.toHaveBeenCalled();
  });

  it("does nothing for a signed-out visitor", async () => {
    const source = fakeSource(null);
    await mount(source);
    vi.advanceTimersByTime(REFRESH_AFTER_MS + 1);
    wake();
    await settle();
    expect(source.refresh).not.toHaveBeenCalled();
  });

  it("keeps the session it has when the read fails", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const source = fakeSource(player);
    await mount(source);
    source.refresh.mockRejectedValue(new Error("offline"));
    vi.advanceTimersByTime(REFRESH_AFTER_MS + 1);
    wake();
    await settle();
    expect(shown()).toBe("Sam player");
    expect(logged).toHaveBeenCalled();
  });
});

describe("AuthProvider and the email this tab was waiting on", () => {
  const ASKED = 1_800_000_000_000;
  const waiting = { email: "sam@example.com", sentAt: ASKED };
  beforeEach(() => window.sessionStorage.clear());

  it("forgets it once someone is signed in, however they got in", async () => {
    rememberSentEmail(waiting);
    let report!: (session: Session | null) => void;
    const source: SessionSource = {
      ...fakeSource(null),
      subscribe: (onChange) => {
        report = onChange;
        return () => {};
      },
    };
    await mount(source);
    // Still signed out: a reload comes back to "Check your email".
    expect(sentEmail(ASKED)).toEqual(waiting);

    act(() => report(player));
    expect(shown()).toBe("Sam player");
    expect(sentEmail(ASKED)).toBeNull();
  });

  it("forgets it when the page loads already signed in, as after opening the email's link in this tab", async () => {
    rememberSentEmail(waiting);
    await mount(fakeSource(player));
    expect(sentEmail(ASKED)).toBeNull();
  });
});
