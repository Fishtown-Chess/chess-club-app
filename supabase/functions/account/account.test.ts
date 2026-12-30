// Asking for an account to be deleted: the order of the write, the emails and the sign-out, and
// that only the database's refusal fails the request.
import { assertEquals, assertRejects } from "@std/assert";
import { type Asking, askToRemove } from "./account.ts";

const MARKED = { changed: true, removeAfter: "2027-01-29T12:00:00+00:00" };

function recording(parts: Partial<Asking> = {}): { doing: Asking; did: string[] } {
  const did: string[] = [];
  const doing: Asking = {
    ask: (userId, name) => {
      did.push(`ask ${userId} ${name}`);
      return Promise.resolve(MARKED);
    },
    sendDue: () => {
      did.push("send");
      return Promise.resolve();
    },
    signOutEverywhere: (token) => {
      did.push(`sign out ${token}`);
      return Promise.resolve();
    },
    ...parts,
  };
  return { doing, did };
}

Deno.test("the account is marked, then the freed spaces are told, then every session ends", async () => {
  const { doing, did } = recording();
  assertEquals(await askToRemove(doing, "ana", "token-1", "Ana Able"), MARKED);
  assertEquals(did, ["ask ana Ana Able", "send", "sign out token-1"]);
});

Deno.test("a refusal by the database is the answer, and nobody is signed out", async () => {
  const { doing, did } = recording({ ask: () => Promise.reject(new Error("the name does not match the account")) });
  await assertRejects(() => askToRemove(doing, "ana", "token-1", "Anna"), Error, "the name does not match");
  assertEquals(did, []);
});

Deno.test("an email that cannot be sent, or a sign-out Auth refuses, does not undo the answer", async () => {
  const { doing, did } = recording({
    sendDue: () => Promise.reject(new Error("no mailer")),
    signOutEverywhere: () => Promise.reject(new Error("auth is down")),
  });
  assertEquals(await askToRemove(doing, "ana", "token-1", "Ana Able"), MARKED);
  assertEquals(did, ["ask ana Ana Able"]);
});

Deno.test("asking again for an account that is marked already sends nothing and signs nobody out", async () => {
  const already = { changed: false, removeAfter: MARKED.removeAfter };
  const { doing, did } = recording({ ask: () => Promise.resolve(already) });
  assertEquals(await askToRemove(doing, "ana", "token-2", "Ana Able"), already);
  assertEquals(did, []);
});
