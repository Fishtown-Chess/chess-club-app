// close-night: end a night and write its table.
//
//   POST /functions/v1/close-night   { "eventId": "<uuid>" }
//   POST /functions/v1/close-night   { "eventId": "<uuid>", "armageddon": [{ "quad": 1, "winner": "<uuid>" }] }
//
// Admins, and organizers listed for the night's league. A Swiss night: closes it once every game of every round is settled,
// after however many rounds it reached: makes the reported results final, ranks the night with
// swissNightResults() from packages/rules, writes event_results, rebuilds the season's standings
// and sets the night closed. A Ladder night: closes it once every game of every
// quad is settled and every quad tied for first has its `armageddon` winner: ranks each quad, moves
// winners up and last places down, counts missed weeks, and writes event_results (with the quad),
// the season's ladder_positions and its standings. Asking again once it is closed answers with the
// table and changes nothing. Refusals: 409 `cannot-close` with the `blockers`. See
// supabase/README.md.
import { requireRunsNight, requireStaff, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import { readBody, serve, uuidField } from "../_shared/http.ts";
import { nightFormat } from "../_shared/night-state.ts";
import { closeNight } from "./close.ts";
import { armageddonField, closeLadderNight } from "./ladder.ts";

Deno.serve(serve(async (request) => {
  const admin = serviceClient();
  const identity = supabaseIdentity(admin);
  const staff = await requireStaff(request, identity);
  const body = await readBody(request);
  const eventId = uuidField(body, "eventId");
  const caller = await requireRunsNight(staff, identity, eventId);
  const armageddon = armageddonField(body);
  // A night's format is fixed once it has a round, and the database checks it again.
  if (await nightFormat(admin, eventId) === "ladder") return await closeLadderNight(admin, caller, eventId, armageddon);
  return await closeNight(admin, caller, eventId);
}));
