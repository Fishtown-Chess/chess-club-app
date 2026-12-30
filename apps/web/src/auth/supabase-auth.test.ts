import type { AuthChangeEvent, Session as AuthSession, SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { SignInError, type Session } from "./auth";
import { supabaseSessionSource, supabaseSignIn } from "./supabase-auth";

type Row = { data: Record<string, unknown> | null; error: { message: string } | null };

const authSession = (id: string, email = `${id}@example.com`) => ({ user: { id, email } }) as AuthSession;

/** A stand-in for the Supabase client: just the calls supabase-auth.ts makes. */
function fakeClient(
  rows: { profiles?: Row; roles?: Row; agreement?: Row; ban?: Row; account_removals?: Row; sees?: { data: boolean | null; error: { message: string } | null } } = {},
) {
  let listener: (event: AuthChangeEvent, session: AuthSession | null) => void = () => {};
  const queries: { table: string; columns: string; column: string; value: string }[] = [];
  const unsubscribe = vi.fn();
  const auth = {
    getSession: vi.fn(() => Promise.resolve({ data: { session: null as AuthSession | null }, error: null })),
    onAuthStateChange: vi.fn((callback: typeof listener) => {
      listener = callback;
      return { data: { subscription: { unsubscribe } } };
    }),
    signOut: vi.fn(() => Promise.resolve({ error: null as { message: string } | null })),
    signInWithOtp: vi.fn(() => Promise.resolve({ error: null as { status?: number; code?: string } | null })),
    verifyOtp: vi.fn(() => Promise.resolve({ error: null as { status?: number; code?: string } | null })),
    signInWithOAuth: vi.fn(() => Promise.resolve({ error: null as { message: string } | null })),
  };
  const from = (table: "profiles" | "roles" | "account_removals") => ({
    select: (columns: string) => ({
      eq: (column: string, value: string) => ({
        maybeSingle: () => {
          queries.push({ table, columns, column, value });
          // Not marked for removal unless the test says so.
          const fallback =
            table === "profiles" ? { display_name: "Marcus Bell", confirmed_at: "2026-11-01T19:00:00+00:00" } : table === "roles" ? { role: "player" } : null;
          return Promise.resolve(rows[table] ?? { data: fallback, error: null });
        },
      }),
    }),
  });
  // The player's own agreement to the rules and terms, and their own ban in force,
  // which only a function gives them. No ban unless the test says so.
  const asked: string[] = [];
  // Whether they see other members yet is one answer, not a row: yes unless the test says so.
  const rpc = (name: string) => {
    if (name === "sees_members") {
      asked.push(name);
      return Promise.resolve(rows.sees ?? { data: true, error: null });
    }
    return {
      maybeSingle: () => {
        asked.push(name);
        if (name === "my_ban") return Promise.resolve(rows.ban ?? { data: null, error: null });
        return Promise.resolve(rows.agreement ?? { data: { version: 1, agreed_at: "2026-11-15T19:00:00+00:00" }, error: null });
      },
    };
  };
  return {
    client: { auth, from, rpc } as unknown as SupabaseClient<Database>,
    auth,
    queries,
    asked,
    unsubscribe,
    emit: (event: AuthChangeEvent, session: AuthSession | null) => listener(event, session),
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("supabaseSessionSource", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("loads nobody when there is no stored session", async () => {
    const fake = fakeClient();
    await expect(supabaseSessionSource(fake.client).load()).resolves.toBeNull();
    expect(fake.queries).toEqual([]);
  });

  it("loads the player with their name, and their one role as a list", async () => {
    const fake = fakeClient({ roles: { data: { role: "admin" }, error: null } });
    fake.auth.getSession.mockResolvedValue({ data: { session: authSession("u1", "marcus.bell@example.com") }, error: null });

    await expect(supabaseSessionSource(fake.client).load()).resolves.toEqual({
      user: { id: "u1", email: "marcus.bell@example.com" },
      profile: { displayName: "Marcus Bell", confirmed: true, termsVersion: 1 },
      roles: ["admin"],
    });
    expect(fake.queries).toEqual([
      { table: "profiles", columns: "display_name, confirmed_at", column: "id", value: "u1" },
      { table: "roles", columns: "role", column: "user_id", value: "u1" },
      // Their own row, by id: an admin could read everyone's.
      { table: "account_removals", columns: "remove_after", column: "user_id", value: "u1" },
    ]);
    expect(fake.asked).toEqual(["my_terms_agreement", "my_ban", "sees_members"]);
  });

  // A ban in force shows the player one plain page; the session says until when.
  it("reads a ban in force on the player, and until when", async () => {
    const fake = fakeClient({ ban: { data: { starts_at: "2026-11-15T19:00:00+00:00", ends_at: "2026-12-15T05:00:00+00:00" }, error: null } });
    fake.auth.getSession.mockResolvedValue({ data: { session: authSession("u1") }, error: null });
    const session = await supabaseSessionSource(fake.client).load();
    expect(session?.suspended).toEqual({ until: "2026-12-15T05:00:00+00:00" });
  });

  it("reads a ban until lifted as no end", async () => {
    const fake = fakeClient({ ban: { data: { starts_at: "2026-11-15T19:00:00+00:00", ends_at: null }, error: null } });
    fake.auth.getSession.mockResolvedValue({ data: { session: authSession("u1") }, error: null });
    const session = await supabaseSessionSource(fake.client).load();
    expect(session?.suspended).toEqual({ until: null });
  });

  it("leaves a ban out when it cannot be read, and reads it again next time", async () => {
    const rows: { ban?: Row } = { ban: { data: null, error: { message: "network" } } };
    const fake = fakeClient(rows);
    fake.auth.getSession.mockResolvedValue({ data: { session: authSession("u1") }, error: null });
    const source = supabaseSessionSource(fake.client);
    const session = await source.load();
    expect(session).not.toHaveProperty("suspended");
    expect(console.error).toHaveBeenCalledWith("Could not read whether the account is suspended", { message: "network" });

    rows.ban = { data: { starts_at: "2026-11-15T19:00:00+00:00", ends_at: null }, error: null };
    await expect(source.load()).resolves.toMatchObject({ suspended: { until: null } });
  });

  // The version decides whether the app asks them to agree before anything else.
  it("reads which version of the rules and terms the player agreed to, and none yet as null", async () => {
    const fake = fakeClient({ agreement: { data: { version: null, agreed_at: null }, error: null } });
    fake.auth.getSession.mockResolvedValue({ data: { session: authSession("u1") }, error: null });
    const session = await supabaseSessionSource(fake.client).load();
    expect(session?.profile).toEqual({ displayName: "Marcus Bell", confirmed: true, termsVersion: null });
  });

  it("leaves the version out when it cannot be read, and reads it again next time", async () => {
    const rows: { agreement?: Row } = { agreement: { data: null, error: { message: "network" } } };
    const fake = fakeClient(rows);
    fake.auth.getSession.mockResolvedValue({ data: { session: authSession("u1") }, error: null });
    const source = supabaseSessionSource(fake.client);
    const session = await source.load();
    // Not asked to agree on a failed read: the database still refuses a first save without it.
    expect(session?.profile).toEqual({ displayName: "Marcus Bell", confirmed: true });
    expect(console.error).toHaveBeenCalled();

    delete rows.agreement;
    await expect(source.load()).resolves.toMatchObject({ profile: { termsVersion: 1 } });
    expect(fake.asked).toEqual(["my_terms_agreement", "my_ban", "sees_members", "my_terms_agreement", "my_ban", "sees_members"]);
  });

  // An account that has never checked in sees no other member yet.
  it("says the account is new here while the database says it does not see members", async () => {
    const fake = fakeClient({ sees: { data: false, error: null } });
    fake.auth.getSession.mockResolvedValue({ data: { session: authSession("u1") }, error: null });
    await expect(supabaseSessionSource(fake.client).load()).resolves.toMatchObject({ newHere: true });
  });

  // An account its player asked to have deleted shows them one page; the session says when it goes.
  it("says when the account goes while it is marked for removal, and not that it is new here", async () => {
    const fake = fakeClient({
      sees: { data: false, error: null },
      account_removals: { data: { remove_after: "2027-01-29T15:00:00+00:00" }, error: null },
    });
    fake.auth.getSession.mockResolvedValue({ data: { session: authSession("u1") }, error: null });
    const session = await supabaseSessionSource(fake.client).load();
    expect(session?.leaving).toEqual({ removeAfter: "2027-01-29T15:00:00+00:00" });
    expect(session).not.toHaveProperty("newHere");
  });

  it("leaves that out when it is not marked, and tries again later when it could not be read", async () => {
    const plain = fakeClient();
    plain.auth.getSession.mockResolvedValue({ data: { session: authSession("u1") }, error: null });
    expect(await supabaseSessionSource(plain.client).load()).not.toHaveProperty("leaving");
    const unread = fakeClient({ account_removals: { data: null, error: { message: "network" } } });
    unread.auth.getSession.mockResolvedValue({ data: { session: authSession("u1") }, error: null });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const source = supabaseSessionSource(unread.client);
    expect(await source.load()).not.toHaveProperty("leaving");
    expect(console.error).toHaveBeenCalledWith("Could not read whether the account is marked for removal", { message: "network" });
    // The failed read is not kept: the next look asks again.
    await source.load();
    expect(unread.queries.filter((query) => query.table === "account_removals")).toHaveLength(2);
  });

  it("leaves that out for a member, for a banned player, and when it could not be read", async () => {
    const member = fakeClient();
    member.auth.getSession.mockResolvedValue({ data: { session: authSession("u1") }, error: null });
    expect(await supabaseSessionSource(member.client).load()).not.toHaveProperty("newHere");
    // A ban has its own page, and says no to sees_members() too.
    const banned = fakeClient({
      sees: { data: false, error: null },
      ban: { data: { starts_at: "2026-11-01T00:00:00+00:00", ends_at: null }, error: null },
    });
    banned.auth.getSession.mockResolvedValue({ data: { session: authSession("u1") }, error: null });
    const suspended = await supabaseSessionSource(banned.client).load();
    expect(suspended).toMatchObject({ suspended: { until: null } });
    expect(suspended).not.toHaveProperty("newHere");
    const unread = fakeClient({ sees: { data: null, error: { message: "offline" } } });
    unread.auth.getSession.mockResolvedValue({ data: { session: authSession("u1") }, error: null });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await supabaseSessionSource(unread.client).load()).not.toHaveProperty("newHere");
    expect(console.error).toHaveBeenCalled();
  });

  it("has no profile until the row exists", async () => {
    const fake = fakeClient({ profiles: { data: null, error: null } });
    fake.auth.getSession.mockResolvedValue({ data: { session: authSession("u1") }, error: null });
    const session = await supabaseSessionSource(fake.client).load();
    expect(session?.profile).toBeNull();
  });

  it("shows the player's view when the role cannot be read", async () => {
    const fake = fakeClient({ roles: { data: null, error: { message: "network" } } });
    fake.auth.getSession.mockResolvedValue({ data: { session: authSession("u1") }, error: null });
    const session = await supabaseSessionSource(fake.client).load();
    expect(session?.roles).toEqual(["player"]);
    expect(console.error).toHaveBeenCalled();
  });

  it("fails the load when the stored session cannot be read", async () => {
    const fake = fakeClient();
    fake.auth.getSession.mockResolvedValue({ data: { session: null }, error: { message: "storage" } } as never);
    await expect(supabaseSessionSource(fake.client).load()).rejects.toEqual({ message: "storage" });
  });

  it("reports a sign-in that happens after load", async () => {
    const fake = fakeClient({ roles: { data: { role: "organizer" }, error: null } });
    const seen: (Session | null)[] = [];
    supabaseSessionSource(fake.client).subscribe((session) => seen.push(session));

    fake.emit("SIGNED_IN", authSession("u2", "priya.raman@example.com"));
    await settle();

    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ user: { id: "u2", email: "priya.raman@example.com" }, roles: ["organizer"] });
  });

  it("reports a sign-out", () => {
    const fake = fakeClient();
    const seen: (Session | null)[] = [];
    supabaseSessionSource(fake.client).subscribe((session) => seen.push(session));
    fake.emit("SIGNED_OUT", null);
    expect(seen).toEqual([null]);
  });

  it("leaves the session the page starts with to load()", async () => {
    const fake = fakeClient();
    const seen: (Session | null)[] = [];
    supabaseSessionSource(fake.client).subscribe((session) => seen.push(session));
    fake.emit("INITIAL_SESSION", authSession("u1"));
    fake.emit("INITIAL_SESSION", null);
    await settle();
    expect(seen).toEqual([]);
    expect(fake.queries).toEqual([]);
  });

  it("looks the player up once when a link brings them back: load and the sign-in event share it", async () => {
    const fake = fakeClient();
    fake.auth.getSession.mockResolvedValue({ data: { session: authSession("u1") }, error: null });
    const source = supabaseSessionSource(fake.client);
    const seen: (Session | null)[] = [];
    source.subscribe((session) => seen.push(session));

    const loading = source.load();
    fake.emit("SIGNED_IN", authSession("u1"));
    const loaded = await loading;
    await settle();

    expect(fake.queries).toHaveLength(3); // one profile, one role, one look for a removal
    expect(seen).toEqual([loaded]);
  });

  it("does not look the same player up again when the token refreshes or the tab wakes", async () => {
    const fake = fakeClient();
    supabaseSessionSource(fake.client).subscribe(() => {});
    fake.emit("SIGNED_IN", authSession("u1"));
    await settle();
    fake.emit("TOKEN_REFRESHED", authSession("u1"));
    fake.emit("SIGNED_IN", authSession("u1"));
    await settle();
    expect(fake.queries).toHaveLength(3);
  });

  it("looks up a different player who signs in on the same device", async () => {
    const fake = fakeClient();
    const seen: (Session | null)[] = [];
    supabaseSessionSource(fake.client).subscribe((session) => seen.push(session));
    fake.emit("SIGNED_IN", authSession("u1"));
    await settle();
    fake.emit("SIGNED_OUT", null);
    fake.emit("SIGNED_IN", authSession("u2"));
    await settle();
    expect(seen.map((session) => session?.user.id ?? null)).toEqual(["u1", null, "u2"]);
  });

  it("stays signed out when a sign-out overtakes a lookup", async () => {
    const fake = fakeClient();
    const seen: (Session | null)[] = [];
    supabaseSessionSource(fake.client).subscribe((session) => seen.push(session));
    fake.emit("SIGNED_IN", authSession("u1"));
    fake.emit("SIGNED_OUT", null);
    await settle();
    expect(seen).toEqual([null]);
  });

  it("reads the player again on refresh, and returns what it finds now", async () => {
    const rows: { profiles: Row; roles: Row } = {
      profiles: { data: { display_name: "Player 0c875af8", confirmed_at: null }, error: null },
      roles: { data: { role: "player" }, error: null },
    };
    const fake = fakeClient(rows);
    fake.auth.getSession.mockResolvedValue({ data: { session: authSession("u1") }, error: null });
    const source = supabaseSessionSource(fake.client);
    // A new account: the database has not seen the player save their profile yet.
    await expect(source.load()).resolves.toMatchObject({ profile: { displayName: "Player 0c875af8", confirmed: false } });

    rows.profiles = { data: { display_name: "Rosa Rookie", confirmed_at: "2026-11-12T19:00:00+00:00" }, error: null };
    rows.roles = { data: { role: "organizer" }, error: null };
    await expect(source.refresh()).resolves.toMatchObject({
      profile: { displayName: "Rosa Rookie", confirmed: true },
      roles: ["organizer"],
    });
    expect(fake.queries).toHaveLength(6); // three reads for load, three more for refresh
  });

  it("refreshes to nobody when the session has gone", async () => {
    const fake = fakeClient();
    const source = supabaseSessionSource(fake.client);
    await expect(source.refresh()).resolves.toBeNull();
    expect(fake.queries).toEqual([]);
  });

  it("fails the refresh when the stored session cannot be read", async () => {
    const fake = fakeClient();
    fake.auth.getSession.mockResolvedValue({ data: { session: null }, error: { message: "storage" } } as never);
    await expect(supabaseSessionSource(fake.client).refresh()).rejects.toEqual({ message: "storage" });
  });

  it("gives overlapping refreshes the same, newest answer", async () => {
    // The name changes between the two reads: the first read sees "First", the second "Second".
    let reads = 0;
    const rows = {
      get profiles(): Row {
        reads += 1;
        return { data: { display_name: reads === 1 ? "First" : "Second" }, error: null };
      },
      roles: { data: { role: "player" }, error: null },
    };
    const fake = fakeClient(rows);
    fake.auth.getSession.mockResolvedValue({ data: { session: authSession("u1") }, error: null });
    const source = supabaseSessionSource(fake.client);

    const [first, second] = await Promise.all([source.refresh(), source.refresh()]);
    expect(reads).toBe(2);

    // Neither comes back signed out, and neither is left holding the older name.
    expect(second?.profile?.displayName).toBe("Second");
    expect(first?.profile?.displayName).toBe("Second");
  });

  it("tries a failed lookup again the next time the client reports the session", async () => {
    const rows: { profiles: Row; roles: Row } = {
      profiles: { data: { display_name: "Marcus Bell" }, error: null },
      roles: { data: null, error: { message: "network" } },
    };
    const fake = fakeClient(rows);
    const seen: (Session | null)[] = [];
    supabaseSessionSource(fake.client).subscribe((session) => seen.push(session));

    fake.emit("SIGNED_IN", authSession("u1"));
    await settle();
    expect(seen.at(-1)?.roles).toEqual(["player"]);

    rows.roles = { data: { role: "admin" }, error: null };
    fake.emit("TOKEN_REFRESHED", authSession("u1"));
    await settle();
    expect(seen.at(-1)?.roles).toEqual(["admin"]);

    // Now that it has the answer, it stops asking.
    fake.emit("TOKEN_REFRESHED", authSession("u1"));
    await settle();
    expect(fake.queries).toHaveLength(6);
  });

  it("stops listening when unsubscribed", () => {
    const fake = fakeClient();
    supabaseSessionSource(fake.client).subscribe(() => {})();
    expect(fake.unsubscribe).toHaveBeenCalledOnce();
  });

  it("signs out of this device only", async () => {
    const fake = fakeClient();
    await supabaseSessionSource(fake.client).signOut();
    expect(fake.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("does not throw when the server cannot confirm the sign-out", async () => {
    const fake = fakeClient();
    fake.auth.signOut.mockResolvedValue({ error: { message: "offline" } });
    await expect(supabaseSessionSource(fake.client).signOut()).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });

  // A session can stop without the player asking: the Auth client cannot renew it, or it is ended
  // in another tab. The app says so on the sign-in screen, so the source has to tell the two apart.
  describe("a session that ended by itself", () => {
    it("says so of a sign-out nobody asked for here", () => {
      const fake = fakeClient();
      const told: unknown[][] = [];
      supabaseSessionSource(fake.client).subscribe((...heard) => told.push(heard));
      fake.emit("SIGNED_OUT", null);
      expect(told).toEqual([[null, true]]);
    });

    it("does not say so of the player's own Sign out, which the Auth client reports while it is under way", async () => {
      const fake = fakeClient();
      const told: unknown[][] = [];
      const source = supabaseSessionSource(fake.client);
      source.subscribe((...heard) => told.push(heard));
      fake.auth.signOut.mockImplementation(() => {
        fake.emit("SIGNED_OUT", null);
        return Promise.resolve({ error: null });
      });
      await source.signOut();
      expect(told).toEqual([[null, false]]);
      // Signed in again, and later signed out from somewhere else: that one is an ending.
      fake.emit("SIGNED_OUT", null);
      expect(told[1]).toEqual([null, true]);
    });

    it("goes back to telling them apart when the player's own sign-out could not be confirmed", async () => {
      const fake = fakeClient();
      const told: unknown[][] = [];
      const source = supabaseSessionSource(fake.client);
      source.subscribe((...heard) => told.push(heard));
      fake.auth.signOut.mockRejectedValue(new Error("offline"));
      await expect(source.signOut()).rejects.toThrow("offline");
      fake.emit("SIGNED_OUT", null);
      expect(told).toEqual([[null, true]]);
    });

    it("tells the first subscriber of a stored session that was dropped before anyone was listening", async () => {
      const fake = fakeClient();
      const source = supabaseSessionSource(fake.client);
      // The Auth client starts on the stored session as it is made, finds it cannot be used, and says so at once.
      fake.emit("SIGNED_OUT", null);
      const told: unknown[][] = [];
      // A subscriber that comes and goes at once, as React's does while developing, does not use it up.
      source.subscribe((...heard) => told.push(["gone", ...heard]))();
      source.subscribe((...heard) => told.push(heard));
      expect(told).toEqual([]);
      await settle();
      expect(told).toEqual([[null, true]]);
      // It is told once.
      source.subscribe((...heard) => told.push(["later", ...heard]));
      await settle();
      expect(told).toEqual([[null, true]]);
    });

    it("has nothing to tell a subscriber when no session was dropped", async () => {
      const fake = fakeClient();
      const told: unknown[][] = [];
      supabaseSessionSource(fake.client).subscribe((...heard) => told.push(heard));
      await settle();
      expect(told).toEqual([]);
    });
  });
});

describe("supabaseSignIn", () => {
  const config = { supabaseUrl: "http://127.0.0.1:54321", supabaseAnonKey: "anon-key" };
  const origin = "http://localhost:5173";
  const settings = (google: boolean, ok = true) =>
    vi.fn(() => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve({ external: { google } }) }));

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("emails a link that comes back to this site", async () => {
    const fake = fakeClient();
    await supabaseSignIn(fake.client, config, origin).sendMagicLink("sam@example.com");
    expect(fake.auth.signInWithOtp).toHaveBeenCalledWith({
      email: "sam@example.com",
      options: { emailRedirectTo: origin },
    });
  });

  it.each([
    [{ status: 429, code: "over_email_send_rate_limit" }, "rate-limited"],
    [{ status: 400, code: "email_address_invalid" }, "invalid-email"],
    [{ status: 400, code: "validation_failed" }, "invalid-email"],
    [{ status: 500, code: "unexpected_failure" }, "failed"],
    [{}, "failed"],
  ] as const)("turns the Auth error %j into the problem %s", async (error, problem) => {
    const fake = fakeClient();
    fake.auth.signInWithOtp.mockResolvedValue({ error });
    const attempt = supabaseSignIn(fake.client, config, origin).sendMagicLink("sam@example.com");
    await expect(attempt).rejects.toBeInstanceOf(SignInError);
    await expect(attempt).rejects.toMatchObject({ problem });
  });

  // The bot check, only in a build with a Turnstile site key.
  describe("with the bot check on", () => {
    const botCheck = (answer: () => Promise<string>) => ({ slot: vi.fn(), token: vi.fn(answer) });

    it("offers the screen a place for the widget only when the check is on", () => {
      expect(supabaseSignIn(fakeClient().client, config, origin).botCheckSlot).toBeUndefined();
      const check = botCheck(() => Promise.resolve("t"));
      const element = document.createElement("div");
      supabaseSignIn(fakeClient().client, config, origin, check).botCheckSlot!(element);
      expect(check.slot).toHaveBeenCalledExactlyOnceWith(element);
    });

    it("sends a fresh token with the request for a sign-in email, and with the code", async () => {
      const fake = fakeClient();
      let next = 0;
      const check = botCheck(() => Promise.resolve(`token-${(next += 1)}`));
      const signIn = supabaseSignIn(fake.client, config, origin, check);
      await signIn.sendMagicLink("sam@example.com");
      expect(fake.auth.signInWithOtp).toHaveBeenCalledWith({
        email: "sam@example.com",
        options: { emailRedirectTo: origin, captchaToken: "token-1" },
      });
      await signIn.verifyEmailCode("sam@example.com", "123456");
      expect(fake.auth.verifyOtp).toHaveBeenCalledExactlyOnceWith({
        email: "sam@example.com",
        token: "123456",
        type: "email",
        options: { captchaToken: "token-2" },
      });
    });

    it("stops with the bot check's own problem when the check cannot be made, and asks the Auth server nothing", async () => {
      const fake = fakeClient();
      const signIn = supabaseSignIn(fake.client, config, origin, botCheck(() => Promise.reject(new Error("no script"))));
      await expect(signIn.sendMagicLink("sam@example.com")).rejects.toMatchObject({ problem: "bot-check" });
      await expect(signIn.verifyEmailCode("sam@example.com", "123456")).rejects.toMatchObject({ problem: "bot-check" });
      expect(fake.auth.signInWithOtp).not.toHaveBeenCalled();
      expect(fake.auth.verifyOtp).not.toHaveBeenCalled();
    });

    it("says the same when the Auth server turns the token down", async () => {
      const fake = fakeClient();
      fake.auth.signInWithOtp.mockResolvedValue({ error: { status: 400, code: "captcha_failed" } });
      fake.auth.verifyOtp.mockResolvedValue({ error: { status: 400, code: "captcha_failed" } });
      const signIn = supabaseSignIn(fake.client, config, origin, botCheck(() => Promise.resolve("t")));
      await expect(signIn.sendMagicLink("sam@example.com")).rejects.toMatchObject({ problem: "bot-check" });
      await expect(signIn.verifyEmailCode("sam@example.com", "123456")).rejects.toMatchObject({ problem: "bot-check" });
    });
  });

  it("checks the code from the email as an email code, for an existing account or a new one", async () => {
    const fake = fakeClient();
    await supabaseSignIn(fake.client, config, origin).verifyEmailCode("sam@example.com", "123456");
    expect(fake.auth.verifyOtp).toHaveBeenCalledExactlyOnceWith({ email: "sam@example.com", token: "123456", type: "email" });
  });

  it.each([
    // The Auth server's answer for a code that doesn't match and for one that has expired.
    [{ status: 403, code: "otp_expired" }, "wrong-code"],
    [{ status: 403 }, "wrong-code"],
    [{ status: 429, code: "over_request_rate_limit" }, "too-many-tries"],
    [{ status: 500, code: "unexpected_failure" }, "failed"],
    [{}, "failed"],
  ] as const)("turns the Auth error %j on a code into the problem %s", async (error, problem) => {
    const fake = fakeClient();
    fake.auth.verifyOtp.mockResolvedValue({ error });
    const attempt = supabaseSignIn(fake.client, config, origin).verifyEmailCode("sam@example.com", "123456");
    await expect(attempt).rejects.toBeInstanceOf(SignInError);
    await expect(attempt).rejects.toMatchObject({ problem });
  });

  it("says Google is available when the Auth server has it switched on", async () => {
    const fetch = settings(true);
    vi.stubGlobal("fetch", fetch);
    await expect(supabaseSignIn(fakeClient().client, config, origin).googleAvailable()).resolves.toBe(true);
    expect(fetch).toHaveBeenCalledWith("http://127.0.0.1:54321/auth/v1/settings", { headers: { apikey: "anon-key" } });
  });

  it("says Google is not available when it is switched off", async () => {
    vi.stubGlobal("fetch", settings(false));
    await expect(supabaseSignIn(fakeClient().client, config, origin).googleAvailable()).resolves.toBe(false);
  });

  it.each([
    ["the settings request fails", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["the settings answer is an error", settings(true, false)],
    ["the settings answer has no providers in it", () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) })],
  ])("does not offer Google when %s", async (_name, fetch) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", fetch);
    await expect(supabaseSignIn(fakeClient().client, config, origin).googleAvailable()).resolves.toBe(false);
    vi.restoreAllMocks();
  });

  it("goes to Google, coming back to this site", async () => {
    const fake = fakeClient();
    await supabaseSignIn(fake.client, config, origin).signInWithGoogle();
    expect(fake.auth.signInWithOAuth).toHaveBeenCalledWith({ provider: "google", options: { redirectTo: origin } });
  });

  it("reports a failure when the redirect cannot start", async () => {
    const fake = fakeClient();
    fake.auth.signInWithOAuth.mockResolvedValue({ error: { message: "nope" } });
    await expect(supabaseSignIn(fake.client, config, origin).signInWithGoogle()).rejects.toMatchObject({
      problem: "failed",
    });
  });
});
