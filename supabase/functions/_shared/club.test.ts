// The club's identity as the functions read it, with a fake database. No network.
import { assertEquals, assertRejects } from "@std/assert";
import type { Client } from "./auth.ts";
import { type ClubRow, fromHeader, readClub, toClub } from "./club.ts";

const row: ClubRow = {
  name: "Rookwood Chess Club",
  contact_email: "hello@rookwood.example.com",
  time_zone: "America/New_York",
  time_zone_name: "Rookwood",
  site_url: "https://rookwood.example.com",
  sender_email: "hello@rookwood.example.com",
};

/** A client whose only table is club_settings, answering `answer`, and saying what it was asked. */
function fakeClient(answer: { data: ClubRow | null; error: Error | null }) {
  const asked: string[] = [];
  const client = {
    from(table: string) {
      asked.push(table);
      return {
        select(columns: string) {
          asked.push(columns);
          return { single: () => Promise.resolve(answer) };
        },
      };
    },
  } as unknown as Client;
  return { client, asked };
}

Deno.test("the club is read from the one settings row, in the rules package's names", async () => {
  const { client, asked } = fakeClient({ data: row, error: null });
  assertEquals(await readClub(client), {
    name: "Rookwood Chess Club",
    contactEmail: "hello@rookwood.example.com",
    timeZone: "America/New_York",
    timeZoneName: "Rookwood",
    siteUrl: "https://rookwood.example.com",
    senderEmail: "hello@rookwood.example.com",
  });
  assertEquals(asked, ["club_settings", "name, contact_email, time_zone, time_zone_name, site_url, sender_email"]);
});

Deno.test("a database that cannot answer is an error, not a club with no name", async () => {
  const { client } = fakeClient({ data: null, error: new Error("the database went away") });
  await assertRejects(() => readClub(client), Error, "the database went away");
});

Deno.test("an email is from the club's name and its sending address, the name quoted when it must be", () => {
  assertEquals(fromHeader(toClub(row)), "Rookwood Chess Club <hello@rookwood.example.com>");
  assertEquals(
    fromHeader({ name: "Chess, Tea & Co.", senderEmail: "a@b.example" }),
    '"Chess, Tea & Co." <a@b.example>',
  );
  assertEquals(fromHeader({ name: "Schachklub Köln", senderEmail: "a@b.example" }), '"Schachklub Köln" <a@b.example>');
  assertEquals(
    fromHeader({ name: "Knights\\Bishops", senderEmail: "a@b.example" }),
    '"Knights\\\\Bishops" <a@b.example>',
  );
});
