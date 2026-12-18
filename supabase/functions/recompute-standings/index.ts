// recompute-standings: work a closed night's table out again after a correction.
//
//   POST /functions/v1/recompute-standings   { "eventId": "<uuid>" }
//
// Admins, and organizers listed for the night's league. After an organizer corrects
// a game of a closed night, ranks the night again with swissNightResults(), replaces its
// event_results and rebuilds the season's standings. Answers with the table and whether it changed. Refusals: 409 `cannot-recompute` with the night's
// `status` when it is not closed, or the `blockers` while a game is not settled.
import { requireRunsNight, requireStaff, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import { readBody, serve, uuidField } from "../_shared/http.ts";
import { recomputeStandings } from "./recompute.ts";

Deno.serve(serve(async (request) => {
  const admin = serviceClient();
  const identity = supabaseIdentity(admin);
  const staff = await requireStaff(request, identity);
  const eventId = uuidField(await readBody(request), "eventId");
  return await recomputeStandings(admin, await requireRunsNight(staff, identity, eventId), eventId);
}));
