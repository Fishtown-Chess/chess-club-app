// The unsubscribe page with a fake database. No network.
import { assertEquals, assertStringIncludes } from "@std/assert";
import { unsubscribeResponse } from "./page.ts";

const TOKEN = "d".repeat(64);
const club = { name: "Rookwood Chess Club" };
const URL_WITH_TOKEN = `https://ref.supabase.co/functions/v1/unsubscribe?token=${TOKEN}`;

function fake() {
  const asked: string[] = [];
  return {
    asked,
    unsubscribe: (token: string) => {
      asked.push(token);
      return Promise.resolve(token === TOKEN);
    },
  };
}

Deno.test("opening the link shows a button and changes nothing, so a mail scanner can't unsubscribe anyone", async () => {
  const db = fake();
  const response = await unsubscribeResponse(new Request(URL_WITH_TOKEN), db.unsubscribe, club);
  assertEquals(response.status, 200);
  assertEquals(response.headers.get("Content-Type"), "text/html; charset=utf-8");
  const html = await response.text();
  assertStringIncludes(html, "<h1>Stop calendar emails?</h1>");
  // The club's name is at the foot, and whatever it holds is text, not markup.
  assertStringIncludes(html, "<p>Rookwood Chess Club</p>\n</main>");
  const other = await unsubscribeResponse(new Request(URL_WITH_TOKEN), db.unsubscribe, { name: "Chess & Tea" });
  assertStringIncludes(await other.text(), "<p>Chess &amp; Tea</p>\n</main>");
  assertStringIncludes(html, `<form method="post" action="?token=${TOKEN}">`);
  assertStringIncludes(html, `<input type="hidden" name="token" value="${TOKEN}">`);
  // The club's voice: no em dashes, no exclamation marks in the words.
  assertEquals(/[—!]/.test(html.replace(/^<!doctype html>/i, "").replace(/<[^>]+>/g, "")), false);
  assertEquals(db.asked, []);
});

Deno.test("the button turns the emails off, from the address or the form", async () => {
  const db = fake();
  const done = await unsubscribeResponse(new Request(URL_WITH_TOKEN, { method: "POST" }), db.unsubscribe, club);
  assertEquals(done.status, 200);
  // The web app's /unsubscribe page reads this answer from another origin.
  assertEquals(done.headers.get("Access-Control-Allow-Origin"), "*");
  assertStringIncludes(await done.text(), "<h1>Calendar emails are off</h1>");
  const form = await unsubscribeResponse(
    new Request("https://ref.supabase.co/functions/v1/unsubscribe", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `token=${TOKEN}`,
    }),
    db.unsubscribe,
    club,
  );
  assertEquals(form.status, 200);
  await form.body?.cancel();
  assertEquals(db.asked, [TOKEN, TOKEN]);
});

Deno.test("a mail app's own one-click unsubscribe (RFC 8058) is a POST to the same address", async () => {
  const db = fake();
  const response = await unsubscribeResponse(
    new Request(URL_WITH_TOKEN, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "List-Unsubscribe=One-Click",
    }),
    db.unsubscribe,
    club,
  );
  assertEquals(response.status, 200);
  await response.body?.cancel();
  assertEquals(db.asked, [TOKEN]);
});

Deno.test("a link that is nobody's is a 404 page, and another method a 405", async () => {
  const db = fake();
  for (
    const request of [
      new Request("https://ref.supabase.co/functions/v1/unsubscribe"),
      new Request("https://ref.supabase.co/functions/v1/unsubscribe?token=short", { method: "POST" }),
      new Request("https://ref.supabase.co/functions/v1/unsubscribe", { method: "POST", body: "{}" }),
      new Request(`https://ref.supabase.co/functions/v1/unsubscribe?token=${"e".repeat(64)}`, { method: "POST" }),
    ]
  ) {
    const response = await unsubscribeResponse(request, db.unsubscribe, club);
    assertEquals(response.status, 404);
    assertStringIncludes(await response.text(), "<h1>This link doesn&#39;t work</h1>");
  }
  assertEquals(db.asked, ["e".repeat(64)]);
  const put = await unsubscribeResponse(new Request(URL_WITH_TOKEN, { method: "PUT" }), db.unsubscribe, club);
  assertEquals(put.status, 405);
  await put.body?.cancel();
});
