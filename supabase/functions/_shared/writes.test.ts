import { assertEquals, assertRejects } from "@std/assert";
import type { Caller, Client } from "./auth.ts";
import { HttpError } from "./http.ts";
import { isDue, pairWhatIsDue, refusedBy, writeAs } from "./writes.ts";

// The functions never touch the client here: the pairing and who it is paired as are stand-ins.
const admin = {} as Client;
const organizer: Caller = { userId: "olu", role: "organizer" };
const asOrganizer = () => Promise.resolve(organizer);

Deno.test("a round the database names as ready is a due round; anything else is not", () => {
  assertEquals(isDue({ eventId: "e", round: 2 }), true);
  assertEquals(isDue({ eventId: "e", round: 3, section: 2 }), true);
  for (
    const value of [null, undefined, "e", { eventId: "e" }, { round: 2 }, { eventId: "e", round: 2.5 }, {
      eventId: "e",
      round: 2,
      section: 3,
    }]
  ) {
    assertEquals(isDue(value), false, JSON.stringify(value));
  }
});

Deno.test("nothing ready, nothing paired", async () => {
  let asked = false;
  const answer = await pairWhatIsDue(admin, null, () => {
    asked = true;
    return Promise.resolve();
  }, asOrganizer);
  assertEquals(answer, null);
  assertEquals(asked, false);
});

Deno.test("a ready round is paired as the night's organizer, its section named", async () => {
  const calls: unknown[][] = [];
  const pair = (...args: unknown[]) => {
    calls.push(args.slice(1));
    return Promise.resolve();
  };
  assertEquals(await pairWhatIsDue(admin, { eventId: "e", round: 2 }, pair, asOrganizer), { paired: true, round: 2 });
  assertEquals(await pairWhatIsDue(admin, { eventId: "e", round: 3, section: 1 }, pair, asOrganizer), {
    paired: true,
    round: 3,
    section: 1,
  });
  assertEquals(calls, [[organizer, "e", 2, false, undefined], [organizer, "e", 3, false, 1]]);
});

Deno.test("a pairing refused leaves the write done and says why, and a failure is a server error", async () => {
  const refuse = () => Promise.reject(new HttpError("cannot-pair", "Round 2 cannot be paired yet."));
  assertEquals(await pairWhatIsDue(admin, { eventId: "e", round: 2 }, refuse, asOrganizer), {
    paired: false,
    round: 2,
    reason: "cannot-pair",
  });
  const nobody = () => Promise.reject(new HttpError("not-staff", "There is no organizer or admin."));
  assertEquals(await pairWhatIsDue(admin, { eventId: "e", round: 2, section: 2 }, () => Promise.resolve(), nobody), {
    paired: false,
    round: 2,
    section: 2,
    reason: "not-staff",
  });
  const broken = () => Promise.reject(new Error("the database went away"));
  assertEquals(await pairWhatIsDue(admin, { eventId: "e", round: 2 }, broken, asOrganizer), {
    paired: false,
    round: 2,
    reason: "server-error",
  });
});

Deno.test("the database's refusal is passed on with its code, detail and hint", async () => {
  const refusal = refusedBy({ code: "FSR02", message: "Not yet.", details: "2026-11-21T20:05:00Z", hint: "Wait." });
  assertEquals(refusal.status, 409);
  assertEquals(refusal.code, "refused");
  assertEquals(refusal.details, { sqlState: "FSR02", detail: "2026-11-21T20:05:00Z", hint: "Wait." });
  assertEquals(refusedBy({ message: "No." }).details, { sqlState: null });

  assertEquals(await writeAs("f", Promise.resolve({ data: { due: null }, error: null })), { due: null });
  const refused = await assertRejects(
    () => writeAs("f", Promise.resolve({ data: null, error: { code: "42501", message: "No." } })),
    HttpError,
  );
  assertEquals(refused.details, { sqlState: "42501" });
  await assertRejects(() => writeAs("f", Promise.resolve({ data: null, error: null })), Error, "f() answered nothing.");
});
