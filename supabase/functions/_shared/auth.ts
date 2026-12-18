// Who is calling, and whether they may.
//
// Most functions are for staff: organizers and admins, and each one that changes a night is for
// those who run it: an admin, or an organizer listed for the night's league
// (`requireRunsNight()`). The writes a player makes that can finish a round or queue an email
// are for any signed-in member (`requireSignedIn()`), and the database's own
// policies then decide, as they did for the browser's write. The caller sends the
// signed-in player's access token, as supabase-js does on its own. The token is checked with the
// Auth server, not just decoded, so a signed-out or deleted account is refused, and the role is
// read from `public.roles` with the service role, the same row the database's policies use.
//
// The gateway's own JWT check is switched off for these functions (`verify_jwt = false` in
// config.toml) so that this is the only check, it works with either kind of signing key, and a
// missing token gets the same plain 401 as a bad one.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../../apps/web/src/lib/database.types.ts";
import { HttpError } from "./http.ts";

export type Client = SupabaseClient<Database>;
export type AppRole = Database["public"]["Enums"]["app_role"];
export type StaffRole = Exclude<AppRole, "player">;

/** The organizer or admin a request came from. */
export interface Caller {
  userId: string;
  role: StaffRole;
}

/** How a token becomes a user and a user a role. Supabase in a function, a fake in a unit test. */
export interface Identity {
  /** The user a token belongs to, or null when it is not a live session. */
  userFor(token: string): Promise<string | null>;
  /** The user's role, or null when they have none. */
  roleOf(userId: string): Promise<AppRole | null>;
  /**
   * Whether the user runs the night: an admin, or an organizer listed for its league,
   * the database's `user_runs_night()`. A night that isn't there answers true, so the work
   * that follows says it is missing.
   */
  runsNight(userId: string, eventId: string): Promise<boolean>;
}

/** The token in `Authorization: Bearer <token>`, or null. */
export function bearerToken(request: Request): string | null {
  const header = request.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  return match?.[1] ?? null;
}

/** A signed-in member, whatever their role. */
export interface Member {
  userId: string;
  role: AppRole;
}

/**
 * The caller, if they are signed in: a player's own writes, which the database's
 * policies then decide on. 401 with no live session. A member with no role row is a player.
 */
export async function requireSignedIn(request: Request, identity: Identity): Promise<Member> {
  const token = bearerToken(request);
  if (!token) throw new HttpError("not-signed-in", "Sign in first.");
  const userId = await identity.userFor(token);
  // The same words as no token at all: signed out, supabase-js sends the public key as the token.
  if (!userId) throw new HttpError("not-signed-in", "Sign in first.");
  return { userId, role: await identity.roleOf(userId) ?? "player" };
}

/** The caller, if they are an organizer or an admin. 401 with no live session, 403 for a player. */
export async function requireStaff(request: Request, identity: Identity): Promise<Caller> {
  const { userId, role } = await requireSignedIn(request, identity);
  if (role !== "organizer" && role !== "admin") {
    throw new HttpError("not-staff", "Only an organizer or an admin can do this.");
  }
  return { userId, role };
}

/**
 * The staff caller, if they run this night: an admin, or an organizer listed for the night's league.
 * 403 for an organizer who isn't. Called once the body has named the night, after
 * `requireStaff`, so a player and a missing token are refused before the body is read.
 */
export async function requireRunsNight(caller: Caller, identity: Identity, eventId: string): Promise<Caller> {
  if (caller.role === "admin" || await identity.runsNight(caller.userId, eventId)) return caller;
  throw new HttpError("not-staff", "Only an admin or one of this league's organizers can run this meetup.");
}

type Env = Pick<typeof Deno.env, "get">;

/**
 * The service-role key. Supabase gives every function `SUPABASE_SERVICE_ROLE_KEY`; a project that
 * has moved to the newer secret keys also has them in `SUPABASE_SECRET_KEYS`, a JSON object of
 * name to key. Either works with supabase-js.
 */
export function serviceKey(env: Env): string {
  const legacy = env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const keys = env.get("SUPABASE_SECRET_KEYS");
  if (keys) {
    try {
      const parsed: unknown = JSON.parse(keys);
      if (parsed !== null && typeof parsed === "object") {
        const record = parsed as Record<string, unknown>;
        const key = record.default ?? Object.values(record)[0];
        if (typeof key === "string" && key) return key;
      }
    } catch {
      // Reported below.
    }
  }
  throw new Error("No service-role key: neither SUPABASE_SERVICE_ROLE_KEY nor SUPABASE_SECRET_KEYS is set.");
}

/**
 * A client with the service role. It bypasses row-level security, so a function checks the caller
 * with `requireStaff` first. The database's audit trigger records nothing for the service role, so
 * a function that changes rows does it through a SQL function that takes the caller as `p_actor`
 * and writes the audit rows itself, naming them.
 */
export function serviceClient(env: Env = Deno.env): Client {
  const url = env.get("SUPABASE_URL");
  if (!url) throw new Error("SUPABASE_URL is not set.");
  return createClient<Database>(url, serviceKey(env), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/**
 * Who pairs a round that starts by itself: the organizer who made the
 * night, while they are still an admin, or an organizer who runs the night, and
 * otherwise the admin who has been one longest. The audit log names them, as it would for their
 * own tap: a player's report that finishes a round does not make the player the one who paired the
 * next. 404 for a night that isn't there; 403 when the club has nobody to act as.
 */
export async function scheduleActor(admin: Client, eventId: string): Promise<Caller> {
  const night = await admin.from("events").select("created_by").eq("id", eventId).maybeSingle();
  if (night.error) throw night.error;
  if (!night.data) throw new HttpError("not-found", "No meetup with that id.");
  if (night.data.created_by) {
    const own = await admin.from("roles").select("role").eq("user_id", night.data.created_by).maybeSingle();
    if (own.error) throw own.error;
    const role = own.data?.role;
    if (role === "admin") return { userId: night.data.created_by, role };
    if (role === "organizer" && await supabaseIdentity(admin).runsNight(night.data.created_by, eventId)) {
      return { userId: night.data.created_by, role };
    }
  }
  const first = await admin.from("roles").select("user_id").eq("role", "admin").order("created_at").limit(1)
    .maybeSingle();
  if (first.error) throw first.error;
  if (!first.data) throw new HttpError("not-staff", "There is no organizer or admin to pair the round as.");
  return { userId: first.data.user_id, role: "admin" };
}

/** `Identity` backed by Supabase Auth and `public.roles`. */
export function supabaseIdentity(admin: Client): Identity {
  return {
    async userFor(token) {
      const { data, error } = await admin.auth.getUser(token);
      return error || !data.user ? null : data.user.id;
    },
    async roleOf(userId) {
      const { data, error } = await admin.from("roles").select("role").eq("user_id", userId).maybeSingle();
      if (error) throw error;
      return data?.role ?? null;
    },
    async runsNight(userId, eventId) {
      const { data, error } = await admin.rpc("user_runs_night", { p_user: userId, p_event: eventId });
      if (error) throw error;
      return data === true;
    },
  };
}
