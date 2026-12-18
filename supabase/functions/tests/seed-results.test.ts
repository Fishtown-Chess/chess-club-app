// The seeded closed night's results are what close-night would write. Needs a stack started from
// the seed (`supabase start`, or `supabase db reset`), which loads seeds/90_night_results.sql. It
// reads the seed's own nights only, so it passes on a database the other tests have used too.
import { assertEquals } from "@std/assert";
import { SEED_NIGHTS, seededResults, seedFile } from "../scripts/seed-results.ts";
import { serviceRole } from "./local.ts";

const admin = await serviceRole();
const FIX = "Run `deno task seed-results` from supabase/functions and commit seeds/90_night_results.sql.";

// The seed makes all its rows in one transaction, so its nights share the time they were made. A
// closed night the seed made outside its block of ids would be left out of the file unnoticed.
Deno.test("every closed night the seed makes is one of the seed's nights", async () => {
  const seed = await admin.from("events").select("created_at").gte("id", SEED_NIGHTS.first).lte("id", SEED_NIGHTS.last);
  if (seed.error) throw seed.error;
  assertEquals(seed.data.length > 0, true, "the seed has nights");
  const outside = await admin
    .from("events")
    .select("id, name")
    .eq("status", "closed")
    .in("created_at", [...new Set(seed.data.map((night) => night.created_at))])
    .or(`id.lt.${SEED_NIGHTS.first},id.gt.${SEED_NIGHTS.last}`);
  if (outside.error) throw outside.error;
  assertEquals(
    outside.data,
    [],
    "Number the seed's nights from c0000000-0000-4000-8000-000000000001, as seed.sql does.",
  );
});

Deno.test("the seeded closed nights' results are what close-night works out", async () => {
  const nights = await seededResults(admin);
  assertEquals(nights.length > 0, true, "the seed has a closed night");
  for (const night of nights) {
    const stored = await admin
      .from("event_results")
      .select(
        "user_id, place, games_played, game_points, season_points, wins, draws, losses, byes, forfeit_wins, forfeit_losses",
      )
      .eq("event_id", night.eventId);
    if (stored.error) throw stored.error;
    const byUser = (rows: { user_id: string }[]) =>
      [...rows].map((row) => ({ ...row })).sort((a, b) => (a.user_id < b.user_id ? -1 : 1));
    assertEquals(
      byUser(
        stored.data.map((row) => ({
          ...row,
          game_points: Number(row.game_points),
          season_points: Number(row.season_points),
        })),
      ),
      byUser(night.rows),
      `The seeded results of ${night.eventId} are stale. ${FIX}`,
    );
  }
});

Deno.test("the results file is the one the script writes", async () => {
  const file = await Deno.readTextFile(new URL("../../seeds/90_night_results.sql", import.meta.url));
  assertEquals(file, seedFile(await seededResults(admin)), `seeds/90_night_results.sql is stale. ${FIX}`);
});
