// Who emails-due lets through, with a fake identity and a fake key check. No network.
import { assertEquals, assertRejects } from "@std/assert";
import type { Identity } from "../_shared/auth.ts";
import { HttpError } from "../_shared/http.ts";
import { requireMemberOrTimer } from "./caller.ts";

/** The token "t-ellie" is Ellie's; nothing else is anyone's. */
const identity: Identity = {
  userFor: (token) => Promise.resolve(token === "t-ellie" ? "ellie" : null),
  roleOf: () => Promise.resolve("player"),
  runsNight: () => Promise.resolve(false),
};
const asked: string[] = [];
const isTimerKey = (key: string) => {
  asked.push(key);
  return Promise.resolve(key === "the-databases-own-key");
};

function request(body: string | undefined, token?: string): Request {
  return new Request("http://localhost/emails-due", {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body,
  });
}

async function refused(promise: Promise<unknown>): Promise<number> {
  return (await assertRejects(() => promise, HttpError)).status;
}

Deno.test("a signed-in member is let through, with an empty body or none", async () => {
  assertEquals(await requireMemberOrTimer(request("{}", "t-ellie"), identity, isTimerKey), "member");
  assertEquals(await requireMemberOrTimer(request(undefined, "t-ellie"), identity, isTimerKey), "member");
});

Deno.test("nobody signed in, with no key, is a 401, and the database is not asked about a key", async () => {
  asked.length = 0;
  assertEquals(await refused(requireMemberOrTimer(request("{}"), identity, isTimerKey)), 401);
  assertEquals(await refused(requireMemberOrTimer(request("not json"), identity, isTimerKey)), 401);
  assertEquals(await refused(requireMemberOrTimer(request('{"timer_key": 7}'), identity, isTimerKey)), 401);
  assertEquals(asked, []);
});

Deno.test("the reminders job is let through with the database's key and no sign-in", async () => {
  assertEquals(
    await requireMemberOrTimer(request('{"timer_key": "the-databases-own-key"}'), identity, isTimerKey),
    "timer",
  );
});

Deno.test("a wrong key is a 401, even with a member's sign-in beside it", async () => {
  assertEquals(await refused(requireMemberOrTimer(request('{"timer_key": "a-guess"}'), identity, isTimerKey)), 401);
  assertEquals(
    await refused(requireMemberOrTimer(request('{"timer_key": "a-guess"}', "t-ellie"), identity, isTimerKey)),
    401,
  );
  assertEquals(await refused(requireMemberOrTimer(request('{"timer_key": ""}'), identity, isTimerKey)), 401);
});
