// Supabase Auth behind the app's two seams: SessionSource and SignInMethods.
import type { Session as AuthSession, SupabaseClient } from "@supabase/supabase-js";
import type { Config } from "../lib/config";
import type { Database } from "../lib/database.types";
import { SignInError, type Session, type SessionSource, type SignInMethods, type SignInProblem } from "./auth";
import { turnstileBotCheck, type BotCheck } from "./bot-check";

type Client = SupabaseClient<Database>;

/**
 * Who is signed in, with the name and role the shell shows, the version of the rules and terms
 * they agreed to, a ban in force on them, whether they see other members yet, and whether they
 * have asked for the account to be deleted.
 * RLS lets a player read both rows; the agreement and the ban are theirs alone,
 * through my_terms_agreement() and my_ban(), and sees_members() answers the last. `complete` is
 * false when a lookup failed, so the caller knows to try again later.
 */
async function readPlayer(client: Client, auth: AuthSession): Promise<{ session: Session; complete: boolean }> {
  const id = auth.user.id;
  const [profile, role, agreement, ban, sees, removal] = await Promise.all([
    client.from("profiles").select("display_name, confirmed_at").eq("id", id).maybeSingle(),
    client.from("roles").select("role").eq("user_id", id).maybeSingle(),
    client.rpc("my_terms_agreement").maybeSingle(),
    client.rpc("my_ban").maybeSingle(),
    // Whether they read other members' data yet: false until a first check-in.
    client.rpc("sees_members"),
    // Their own request to have the account deleted, if they made one: an admin reads every row, so theirs is asked for by id.
    client.from("account_removals").select("remove_after").eq("user_id", id).maybeSingle(),
  ]);
  if (profile.error) console.error("Could not read the profile", profile.error);
  if (role.error) console.error("Could not read the role", role.error);
  if (agreement.error) console.error("Could not read the agreement to the rules and terms", agreement.error);
  if (ban.error) console.error("Could not read whether the account is suspended", ban.error);
  if (sees.error) console.error("Could not read whether the account sees members yet", sees.error);
  if (removal.error) console.error("Could not read whether the account is marked for removal", removal.error);
  const leaving = removal.error ? null : removal.data;
  // The generated types call ends_at not null; it is null for a ban until lifted.
  const banned = ban.error ? null : (ban.data as { ends_at: string | null } | null);
  // The generated types call every column of a function's table not null; it is null until they agree.
  const agreedTo = (agreement.data as { version: number | null } | null)?.version ?? null;
  return {
    session: {
      user: { id, email: auth.user.email ?? "" },
      profile: profile.data
        ? {
            displayName: profile.data.display_name,
            confirmed: Boolean(profile.data.confirmed_at),
            // Left out when it could not be read: nobody is held up by a failed read.
            ...(agreement.error ? {} : { termsVersion: agreedTo }),
          }
        : null,
      // public.roles holds one role per user; Session.roles is a list. If the role cannot be read,
      // show the player's view. That only hides links: Postgres policies decide what anyone can do.
      roles: [role.data?.role ?? "player"],
      // Left out when there is no ban, or it could not be read: the database still refuses what a ban stops.
      ...(banned ? { suspended: { until: banned.ends_at } } : {}),
      // A ban says no too, and has its own page; this is only the account that has not been yet.
      // An account on its way out says no as well, and has its own page too.
      ...(!sees.error && sees.data === false && !banned && !leaving ? { newHere: true as const } : {}),
      // Left out when it is not marked, or that could not be read: the database still refuses what a marked account may not do.
      ...(leaving ? { leaving: { removeAfter: leaving.remove_after } } : {}),
    },
    complete: !profile.error && !role.error && !agreement.error && !ban.error && !sees.error && !removal.error,
  };
}

interface Lookup {
  userId: string;
  player: Promise<Session>;
  /** Set once the lookup settles: a failed read is tried again at the next chance. */
  incomplete: boolean;
}

export function supabaseSessionSource(client: Client): SessionSource {
  // One lookup per signed-in user. load() and the sign-in event that arrives beside it share the
  // lookup, and later events for the same user (a refreshed token, the tab waking up) reuse it,
  // unless it failed or the caller asks for a fresh one.
  let current: Lookup | null = null;
  // True while this tab's own "Sign out" is under way, so the sign-out it causes is not taken for
  // a session that ended by itself.
  let leaving = false;

  // The Auth client starts on the stored session the moment it is made, before the app is on
  // screen to listen. A stored session it cannot renew (it has expired, or was ended somewhere
  // else) is dropped there, with one SIGNED_OUT that nobody may be subscribed to hear. This
  // listener hears it, so the first subscriber can be told: otherwise the player lands on the
  // sign-in screen with no word why.
  let subscribed = false;
  let endedUnheard = false;
  client.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT" && !subscribed) endedUnheard = true;
  });

  function playerFor(auth: AuthSession, again = false) {
    if (!current || current.userId !== auth.user.id || current.incomplete || again) {
      const lookup: Lookup = {
        userId: auth.user.id,
        incomplete: false,
        player: readPlayer(client, auth).then(({ session, complete }) => {
          lookup.incomplete = !complete;
          return session;
        }),
      };
      current = lookup;
    }
    return current.player;
  }

  /** Waits for a lookup, and for any newer one that replaced it meanwhile. Null if signed out since. */
  async function settled(player: Promise<Session>) {
    let session = await player;
    while (current && current.player !== player) {
      player = current.player;
      session = await player;
    }
    return current ? session : null;
  }

  return {
    async load() {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      return data.session ? settled(playerFor(data.session)) : null;
    },

    subscribe(onChange) {
      subscribed = true;
      let listening = true;
      // A session that ended before anyone was listening is told to the first subscriber that is
      // still there a moment later: a subscriber that comes and goes at once (React does that to
      // every effect while developing) does not use it up.
      void Promise.resolve().then(() => {
        if (!listening || !endedUnheard) return;
        endedUnheard = false;
        onChange(null, true);
      });
      const { data } = client.auth.onAuthStateChange((event, auth) => {
        // load() reports the session the page starts with.
        if (event === "INITIAL_SESSION") return;
        if (!auth) {
          current = null;
          // Signed out without this tab asking: the session expired, or was ended somewhere else.
          onChange(null, !leaving);
          return;
        }
        // Not awaited: this callback runs inside the auth client's lock, and the lookup needs it.
        const player = playerFor(auth);
        void player.then((session) => {
          if (current?.player === player) onChange(session);
        });
      });
      return () => {
        listening = false;
        data.subscription.unsubscribe();
      };
    },

    async refresh() {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      if (!data.session) return null;
      return settled(playerFor(data.session, true));
    },

    async signOut() {
      // This device only: signing out on the club laptop must not sign out your phone.
      // The local session is gone before the request is sent, so a failure here is only logged.
      leaving = true;
      try {
        const { error } = await client.auth.signOut({ scope: "local" });
        if (error) console.error("Signed out here, but the server did not confirm it", error);
      } finally {
        leaving = false;
      }
    },
  };
}

function problemFor(error: { status?: number | undefined; code?: string | undefined }): SignInProblem {
  if (error.status === 429) return "rate-limited";
  // The Auth server turned the bot check's token down, or wanted one and got none.
  if (error.code === "captcha_failed") return "bot-check";
  if (error.code === "email_address_invalid" || error.code === "validation_failed") return "invalid-email";
  return "failed";
}

/** The Auth server answers a wrong code and an expired one the same way: 403, `otp_expired`. */
function codeProblemFor(error: { status?: number | undefined; code?: string | undefined }): SignInProblem {
  if (error.status === 429) return "too-many-tries";
  if (error.code === "captcha_failed") return "bot-check";
  if (error.code === "otp_expired" || error.status === 403) return "wrong-code";
  return "failed";
}

/**
 * `returnTo` is where a link or Google sends the player back: the site's own origin, which has to
 * be on the Auth server's redirect allow-list (`supabase/config.toml` locally).
 */
export function supabaseSignIn(
  client: Client,
  config: Config,
  returnTo: string,
  // The bot check, only in a build with a Turnstile site key. Tests pass their own.
  botCheck: BotCheck | null = config.turnstileSiteKey ? turnstileBotCheck(config.turnstileSiteKey) : null,
): SignInMethods {
  /** A fresh token for one request, or nothing with the check off. The check failing is the sign-in's problem to say. */
  async function checked(): Promise<{ captchaToken?: string }> {
    if (!botCheck) return {};
    try {
      return { captchaToken: await botCheck.token() };
    } catch (error) {
      throw new SignInError("bot-check", { cause: error });
    }
  }

  return {
    ...(botCheck ? { botCheckSlot: (element: HTMLElement | null) => botCheck.slot(element) } : {}),

    async sendMagicLink(email) {
      const { error } = await client.auth.signInWithOtp({ email, options: { emailRedirectTo: returnTo, ...(await checked()) } });
      if (error) throw new SignInError(problemFor(error), { cause: error });
    },

    // `email` is the type for a code from a sign-in email, whether the email was the magic link one
    // (an existing account) or the confirmation one (a new address).
    async verifyEmailCode(email, code) {
      const check = await checked();
      const { error } = await client.auth.verifyOtp({ email, token: code, type: "email", ...(check.captchaToken ? { options: check } : {}) });
      if (error) throw new SignInError(codeProblemFor(error), { cause: error });
    },

    // Google is off locally, and on a new project, until it has OAuth credentials. A provider that
    // is off answers the redirect with a page of JSON, so the screen asks before offering it.
    async googleAvailable() {
      try {
        const response = await fetch(`${config.supabaseUrl}/auth/v1/settings`, {
          headers: { apikey: config.supabaseAnonKey },
        });
        if (!response.ok) throw new Error(`Auth settings answered ${response.status}`);
        const settings = (await response.json()) as { external?: { google?: boolean } };
        return settings.external?.google === true;
      } catch (error) {
        console.warn("Could not tell whether Google sign-in is on, so it is not offered", error);
        return false;
      }
    },

    async signInWithGoogle() {
      const { error } = await client.auth.signInWithOAuth({ provider: "google", options: { redirectTo: returnTo } });
      if (error) throw new SignInError("failed", { cause: error });
    },
  };
}
