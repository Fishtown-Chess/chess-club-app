// What the function tests need from the local stack: its address and keys, people with each role,
// and a way to call a function as one of them. Everything a test makes, it removes.
//
// The address and keys come from the environment when they are set (CI sets them from
// `supabase status`), and otherwise from running `supabase status` here.
import { createClient } from "@supabase/supabase-js";
import type { AppRole, Client } from "../_shared/auth.ts";
import type { Database } from "../../../apps/web/src/lib/database.types.ts";

export interface Stack {
  url: string;
  anonKey: string;
  serviceKey: string;
}

let stack: Stack | undefined;

export async function localStack(): Promise<Stack> {
  if (stack) return stack;
  let url = Deno.env.get("SUPABASE_URL");
  let anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  let serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) {
    const output = await new Deno.Command("supabase", { args: ["status", "-o", "json"], stderr: "null" }).output();
    if (!output.success) {
      throw new Error("The local stack is not running. Start it with `supabase start` from the repository root.");
    }
    const status = JSON.parse(new TextDecoder().decode(output.stdout)) as Record<string, string>;
    url = status.API_URL;
    anonKey = status.ANON_KEY;
    serviceKey = status.SERVICE_ROLE_KEY;
  }
  if (!url || !anonKey || !serviceKey) throw new Error("Could not find the local stack's address and keys.");
  stack = { url, anonKey, serviceKey };
  return stack;
}

const NO_SESSION = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };

export async function serviceRole(): Promise<Client> {
  const { url, serviceKey } = await localStack();
  return createClient<Database>(url, serviceKey, { auth: NO_SESSION });
}

export interface Person {
  id: string;
  role: AppRole;
  /** A live access token for this person. */
  token: string;
}

/**
 * A new account with the given role, signed in. The database gives every new account a profile
 * and the player role; anything else is set with the service role, as an admin would. An organizer
 * is listed for every league, as every organizer was when leagues' own organizers began to run them,
 * unless `listed` is false: then they run no league's nights.
 */
export async function person(
  admin: Client,
  role: AppRole,
  name: string,
  { listed = true, newHere = false }: { listed?: boolean; newHere?: boolean } = {},
): Promise<Person> {
  const { url, anonKey } = await localStack();
  const email = `fn-test-${crypto.randomUUID()}@example.com`;
  const password = crypto.randomUUID();
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: name },
  });
  if (created.error) throw created.error;
  const id = created.data.user.id;
  if (role !== "player") {
    const { error } = await admin.from("roles").update({ role }).eq("user_id", id);
    if (error) throw error;
  }
  if (role === "organizer" && listed) {
    const leagues = await admin.from("leagues").select("id");
    if (leagues.error) throw leagues.error;
    const { error } = await admin.from("league_organizers").insert(
      leagues.data.map((league) => ({ league_id: league.id, user_id: id })),
    );
    if (error) throw error;
  }
  // A test's player is a member who has been to a night, and so reads what members read,
  // unless the test asks for a new account with `newHere`.
  if (!newHere) {
    const { error } = await admin.from("first_checkins").insert({ user_id: id });
    if (error) throw error;
  }
  const signedIn = await createClient(url, anonKey, { auth: NO_SESSION }).auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;
  return { id, role, token: signedIn.data.session.access_token };
}

/**
 * A new player who never signs in, with an outside rating so the seeding has something to go on.
 * For filling a room: only the people who call a function need a session, and Auth limits how
 * many sign-ins one address may make in five minutes.
 */
export async function member(admin: Client, name: string, rating: number): Promise<{ id: string }> {
  const created = await admin.auth.admin.createUser({
    email: `fn-test-${crypto.randomUUID()}@example.com`,
    email_confirm: true,
    user_metadata: { display_name: name },
  });
  if (created.error) throw created.error;
  const id = created.data.user.id;
  const { error } = await admin
    .from("profiles")
    .update({ external_rating: rating, external_rating_source: "other" })
    .eq("id", id);
  if (error) throw error;
  return { id };
}

/** Checks these people in to a night, as an organizer would. */
export async function checkIn(admin: Client, eventId: string, ids: readonly string[]): Promise<void> {
  const { error } = await admin.from("event_checkins").insert(ids.map((id) => ({ event_id: eventId, user_id: id })));
  if (error) throw error;
}

/**
 * Reports a result on every board of a round that has none, as one of the players would: the game
 * is `submitted` and nobody confirms it. White wins on odd boards and draws on even ones.
 */
export async function reportRound(admin: Client, roundId: string): Promise<void> {
  const games = await admin.from("games").select("id, board").eq("round_id", roundId).eq("result_status", "pending");
  if (games.error) throw games.error;
  for (const game of games.data) {
    const { error } = await admin
      .from("games")
      .update({
        result: game.board % 2 === 1 ? "1-0" : "1/2-1/2",
        result_status: "submitted",
        result_submitted_at: new Date().toISOString(),
      })
      .eq("id", game.id);
    if (error) throw error;
  }
}

/** A client signed in as this person: what the app does with their session. */
export async function clientAs(someone: Person): Promise<Client> {
  const { url, anonKey } = await localStack();
  return createClient<Database>(url, anonKey, {
    auth: NO_SESSION,
    global: { headers: { Authorization: `Bearer ${someone.token}` } },
  });
}

/**
 * A night, open, with check-in open now: three rounds of Swiss unless told otherwise. It starts in
 * an hour, or in `startsInHours`.
 */
export async function makeNight(
  admin: Client,
  name: string,
  options: { format?: "swiss" | "ladder" | "casual"; rounds?: number; seasonId?: string; startsInHours?: number } = {},
): Promise<string> {
  const now = Date.now();
  const { data, error } = await admin
    .from("events")
    .insert({
      name,
      format: options.format ?? "swiss",
      status: "open",
      starts_at: new Date(now + (options.startsInHours ?? 1) * 3_600_000).toISOString(),
      checkin_opens_at: new Date(now - 3_600_000).toISOString(),
      checkin_closes_at: new Date(now + 3_600_000).toISOString(),
      settings: options.format === "ladder" || options.format === "casual" ? {} : { rounds: options.rounds ?? 3 },
      season_id: options.seasonId ?? null,
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

export async function removeNight(admin: Client, id: string): Promise<void> {
  const { error } = await admin.from("events").delete().eq("id", id);
  if (error) throw error;
}

export async function removePeople(admin: Client, people: readonly { id: string }[]): Promise<void> {
  for (const { id } of people) {
    await admin.from("audit_log").delete().eq("actor_id", id);
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) throw error;
  }
}

/** Calls a function the way the browser does, with the public key and, if given, a person's token. */
export async function call(
  name: string,
  options: { token?: string; body?: unknown; method?: string; rawBody?: string } = {},
): Promise<{ status: number; body: unknown; headers: Headers }> {
  const { url, anonKey } = await localStack();
  const headers: Record<string, string> = { apikey: anonKey, "Content-Type": "application/json" };
  if (options.token !== undefined) headers.Authorization = `Bearer ${options.token}`;
  const method = options.method ?? "POST";
  const response = await fetch(`${url}/functions/v1/${name}`, {
    method,
    headers,
    body: method === "GET" || method === "OPTIONS" ? undefined : options.rawBody ?? JSON.stringify(options.body ?? {}),
  });
  const text = await response.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON: kept as text so the assertion shows it.
  }
  return { status: response.status, body, headers: response.headers };
}

/** What a test made, so that it can all be removed afterwards. */
export interface Made {
  people: { id: string }[];
  nights: string[];
  seasons: string[];
}

/** Runs the body, then always removes what it made, nights first, reporting the first failure. */
export async function withCleanup(admin: Client, body: (made: Made) => Promise<void>): Promise<void> {
  const made: Made = { people: [], nights: [], seasons: [] };
  const failures: unknown[] = [];
  try {
    await body(made);
  } catch (error) {
    failures.push(error);
  }
  const cleanups = [
    ...made.nights.map((night) => () => removeNight(admin, night)),
    ...made.seasons.map((season) => async () => {
      const { error } = await admin.from("seasons").delete().eq("id", season);
      if (error) throw error;
    }),
    () => removePeople(admin, made.people),
  ];
  for (const cleanup of cleanups) await cleanup().catch((error: unknown) => failures.push(error));
  if (failures.length > 0) throw failures[0];
}

/** A season running now, scored per game unless told otherwise. */
export async function makeSeason(admin: Client, made: Made, scoringRule = "per_game"): Promise<string> {
  const today = new Date();
  const day = (offset: number) => new Date(today.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
  const { data, error } = await admin
    .from("seasons")
    .insert({ name: "Test season", starts_on: day(-30), ends_on: day(30), scoring_rule: scoringRule })
    .select("id")
    .single();
  if (error) throw error;
  made.seasons.push(data.id);
  return data.id;
}

/** A room of `size` players with distinct ratings, all checked in to a new night. */
export async function room(
  admin: Client,
  made: Made,
  size: number,
  options: { rounds?: number; seasonId?: string; players?: readonly string[] } = {},
): Promise<{ night: string; players: string[] }> {
  const night = await makeNight(admin, `Test night for ${size}`, { rounds: options.rounds ?? 5, ...options });
  made.nights.push(night);
  const players = [...(options.players ?? [])];
  for (let i = players.length; i < size; i++) {
    const { id } = await member(admin, `Player ${i + 1}`, 1900 - i * 37);
    made.people.push({ id });
    players.push(id);
  }
  await checkIn(admin, night, players);
  return { night, players };
}

/**
 * The writes that go through the functions now, as the app makes them: a report, an
 * organizer's result or settlement, a change to a night, a sign-up. Each answers as `call` does; a
 * refusal by the database is a 409 `refused` whose `sqlState` is the code the browser's own write
 * used to get.
 */
export const through = {
  report: (someone: Person, gameId: string, result: string) =>
    call("report-result", { token: someone.token, body: { gameId, result } }),
  settle: (someone: Person, body: Record<string, unknown>) => call("settle-result", { token: someone.token, body }),
  saveNight: (someone: Person, eventId: string, changes: Record<string, unknown>, from: string[] = ["draft", "open"]) =>
    call("save-night", { token: someone.token, body: { eventId, changes, from } }),
  makeNight: (someone: Person, night: Record<string, unknown>) =>
    call("save-night", { token: someone.token, body: { night } }),
  signUp: (someone: Person, eventId: string, userId: string = someone.id) =>
    call("sign-up", { token: someone.token, body: { eventId, userId } }),
  signUpForSeason: (someone: Person, seasonId: string) => call("sign-up", { token: someone.token, body: { seasonId } }),
  // A role, a ban, lifting one and a concern, through the people function.
  people: (someone: Person, body: Record<string, unknown>) => call("people", { token: someone.token, body }),
  // A season, or a league with who runs it, through the leagues function.
  leagues: (someone: Person, body: Record<string, unknown>) => call("leagues", { token: someone.token, body }),
  // "Delete my account" and "Keep my account", through the account function.
  account: (someone: Person, body: Record<string, unknown>) => call("account", { token: someone.token, body }),
  // A draft deleted, through save-night.
  deleteDraft: (someone: Person, eventId: string) =>
    call("save-night", { token: someone.token, body: { eventId, deleteDraft: true } }),
};

/** The SQLSTATE of a refusal from `through`, or null when it went through. */
export function sqlStateOf(answer: { status: number; body: unknown }): string | null {
  if (answer.status === 200) return null;
  const body = answer.body as { error?: string; sqlState?: string | null };
  return body.error === "refused" ? body.sqlState ?? "refused" : `${answer.status} ${body.error}`;
}

/** Throws unless a `through` call went through, saying what came back. */
export function assertThrough(answer: { status: number; body: unknown }, what: string): void {
  if (answer.status !== 200) throw new Error(`${what}: ${answer.status} ${JSON.stringify(answer.body)}`);
}
