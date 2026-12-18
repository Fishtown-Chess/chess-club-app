// night-status: for one night, whether the next round can be paired, and what is in the way.
//
//   POST /functions/v1/night-status   { "eventId": "<uuid>" }
//
// Organizers and admins only, whichever league the night is in: it reads, as staff read every night,
// changes nothing and writes no audit row. The answer is a
// `NightStatusAnswer` (../_shared/night.ts): the `NightStatus`, and who would get the bye if the
// round were paired now; on a night in two rating sections, `sections`, with who is
// in each and each one's bye, and `nextBye` null. The organizer's pairing screen asks before it offers "Pair round N",
// and `pair-round` refuses on the same rules and pairs with the same code.
import { requireStaff, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import { readBody, serve, uuidField } from "../_shared/http.ts";
import { loadNightStatus } from "./load.ts";

Deno.serve(serve(async (request) => {
  const admin = serviceClient();
  await requireStaff(request, supabaseIdentity(admin));
  const eventId = uuidField(await readBody(request), "eventId");
  return await loadNightStatus(admin, eventId);
}));
