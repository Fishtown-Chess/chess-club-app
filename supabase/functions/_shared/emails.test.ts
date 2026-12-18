import { assertEquals } from "@std/assert";
import type { Client } from "./auth.ts";
import { mailerFrom, sendSoon } from "./emails.ts";

/** A client whose only call is calendar_emails_due(), answering `due`, and counting what it was asked. */
function fakeClient(due: number | Error) {
  const asked: string[] = [];
  const client = {
    rpc(name: string) {
      asked.push(name);
      if (name !== "calendar_emails_due") return Promise.resolve({ data: [], error: null });
      return Promise.resolve(due instanceof Error ? { data: null, error: due } : { data: due, error: null });
    },
  } as unknown as Client;
  return { client, asked };
}

Deno.test("with nothing due, nothing is taken", async () => {
  const { client, asked } = fakeClient(0);
  await sendSoon(client, undefined);
  assertEquals(asked, ["calendar_emails_due"]);
});

Deno.test("the send waits for the answer to go where the runtime can, and a failure is only logged", async () => {
  const { client } = fakeClient(new Error("the database went away"));
  const kept: Promise<unknown>[] = [];
  await sendSoon(client, { waitUntil: (promise) => kept.push(promise) });
  assertEquals(kept.length, 1, "handed to the runtime rather than waited for");
  await kept[0];
  // Without a runtime it is waited for, and the failure still does not reach the write.
  await sendSoon(client, undefined);
});

Deno.test("with no Resend key there is no mailer, and everything stays queued", () => {
  assertEquals(mailerFrom({ get: () => undefined }), null);
  assertEquals(typeof mailerFrom({ get: (name) => (name === "RESEND_API_KEY" ? "re_test" : undefined) }), "function");
});
