import { assertEquals, assertRejects, assertThrows } from "@std/assert";
import {
  type AppRole,
  bearerToken,
  type Identity,
  requireRunsNight,
  requireSignedIn,
  requireStaff,
  serviceKey,
} from "./auth.ts";
import { HttpError } from "./http.ts";

/** Tokens "t-<user>" belong to that user; roles come from the map; only priya runs "kids-night". */
function fakeIdentity(roles: Record<string, AppRole | null>): Identity {
  return {
    userFor: (token) => Promise.resolve(token.startsWith("t-") ? token.slice(2) : null),
    roleOf: (userId) => Promise.resolve(roles[userId] ?? null),
    runsNight: (userId, eventId) => Promise.resolve(eventId === "kids-night" && userId === "priya"),
  };
}

const identity = fakeIdentity({ priya: "organizer", marcus: "admin", ellie: "player", ghost: null });
const request = (authorization?: string) =>
  new Request("http://localhost/night-status", {
    method: "POST",
    headers: authorization === undefined ? {} : { Authorization: authorization },
  });

async function refusal(promise: Promise<unknown>): Promise<{ status: number; code: string; message: string }> {
  const error = await assertRejects(() => promise, HttpError);
  return { status: error.status, code: error.code, message: error.message };
}

Deno.test("the bearer token is read from the Authorization header", () => {
  assertEquals(bearerToken(request("Bearer abc.def")), "abc.def");
  assertEquals(bearerToken(request("bearer   abc ")), "abc");
  assertEquals(bearerToken(request()), null);
  assertEquals(bearerToken(request("Basic abc")), null);
  assertEquals(bearerToken(request("Bearer")), null);
  assertEquals(bearerToken(request("Bearer a b")), null);
});

Deno.test("organizers and admins are let through with their role", async () => {
  assertEquals(await requireStaff(request("Bearer t-priya"), identity), { userId: "priya", role: "organizer" });
  assertEquals(await requireStaff(request("Bearer t-marcus"), identity), { userId: "marcus", role: "admin" });
});

Deno.test("no token, or one that is not a live session, is a 401", async () => {
  assertEquals(await refusal(requireStaff(request(), identity)), {
    status: 401,
    code: "not-signed-in",
    message: "Sign in first.",
  });
  assertEquals(await refusal(requireStaff(request("Bearer expired"), identity)), {
    status: 401,
    code: "not-signed-in",
    message: "Sign in first.",
  });
});

Deno.test("a player, or someone with no role at all, is a 403", async () => {
  assertEquals(await refusal(requireStaff(request("Bearer t-ellie"), identity)), {
    status: 403,
    code: "not-staff",
    message: "Only an organizer or an admin can do this.",
  });
  assertEquals(await refusal(requireStaff(request("Bearer t-ghost"), identity)), {
    status: 403,
    code: "not-staff",
    message: "Only an organizer or an admin can do this.",
  });
});

Deno.test("a night is run by an organizer listed for its league, and by any admin", async () => {
  const priya = { userId: "priya", role: "organizer" } as const;
  const jamal = { userId: "jamal", role: "organizer" } as const;
  const marcus = { userId: "marcus", role: "admin" } as const;
  assertEquals(await requireRunsNight(priya, identity, "kids-night"), priya);
  assertEquals(await requireRunsNight(marcus, identity, "kids-night"), marcus);
  assertEquals(await refusal(requireRunsNight(jamal, identity, "kids-night")), {
    status: 403,
    code: "not-staff",
    message: "Only an admin or one of this league's organizers can run this meetup.",
  });
  assertEquals(await refusal(requireRunsNight(priya, identity, "club-night")), {
    status: 403,
    code: "not-staff",
    message: "Only an admin or one of this league's organizers can run this meetup.",
  });
});

const env = (values: Record<string, string>) => ({ get: (name: string) => values[name] });

Deno.test("the service key comes from SUPABASE_SERVICE_ROLE_KEY, or else the newer secret keys", () => {
  assertEquals(serviceKey(env({ SUPABASE_SERVICE_ROLE_KEY: "legacy", SUPABASE_SECRET_KEYS: "{}" })), "legacy");
  assertEquals(serviceKey(env({ SUPABASE_SECRET_KEYS: '{"default":"sb_secret_1","other":"x"}' })), "sb_secret_1");
  assertEquals(serviceKey(env({ SUPABASE_SECRET_KEYS: '{"ci":"sb_secret_2"}' })), "sb_secret_2");
  assertThrows(() => serviceKey(env({})), Error, "No service-role key");
  assertThrows(() => serviceKey(env({ SUPABASE_SECRET_KEYS: "not json" })), Error, "No service-role key");
  assertThrows(() => serviceKey(env({ SUPABASE_SECRET_KEYS: '{"default":""}' })), Error, "No service-role key");
});

Deno.test("any signed-in member is let through to their own writes, with their role", async () => {
  assertEquals(await requireSignedIn(request("Bearer t-ellie"), identity), { userId: "ellie", role: "player" });
  assertEquals(await requireSignedIn(request("Bearer t-priya"), identity), { userId: "priya", role: "organizer" });
  // An account with no role row is a player, as the database's own policies take it.
  assertEquals(await requireSignedIn(request("Bearer t-ghost"), identity), { userId: "ghost", role: "player" });
  assertEquals(await refusal(requireSignedIn(request(), identity)), {
    status: 401,
    code: "not-signed-in",
    message: "Sign in first.",
  });
  assertEquals((await refusal(requireSignedIn(request("Bearer expired"), identity))).status, 401);
});
