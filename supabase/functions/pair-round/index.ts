// pair-round: pair the next round of a Swiss night.
//
//   POST /functions/v1/pair-round   { "eventId": "<uuid>", "round": 2 }
//   POST /functions/v1/pair-round   { "eventId": "<uuid>", "round": 1, "roundRobin": true }
//
// Admins and organizers listed for the night's league. Pairs `round` if it is the
// next round and nothing holds it up, makes the round before final, and answers with the round's
// boards and how it was paired. Asking for a round that is already paired answers with it and
// changes nothing. `roundRobin` is the organizer choosing a round robin for a small room:
// round 1 only, and only when it fits. Later rounds follow the night without being asked. On
// a night in two rating sections round 1 is paired for both sections at once, each
// on its own, every board naming its section, and from round 2 each section pairs its own next
// round, named by `section` (1 or 2):
//
//   POST /functions/v1/pair-round   { "eventId": "<uuid>", "round": 3, "section": 2 }
//
// A round robin is refused there (`cannot-pair`, problem `round-robin-sectioned`), and so is round 2
// on without a section (`cannot-pair`, blocker `paired-by-section`). Refusals: 409 `cannot-pair`
// with the `blockers` night-status names, 409 `wrong-round` with the `nextRound`. See
// supabase/README.md.
//
// A round that starts by itself is paired with this same code by the
// function whose write made the last result of the round before count (report-result,
// settle-result), as the night's organizer; nothing calls this one on a timer.
import { MAX_SWISS_ROUNDS } from "../../../packages/rules/src/index.ts";
import { requireRunsNight, requireStaff, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import { countField, flagField, optionalSectionField, readBody, serve, uuidField } from "../_shared/http.ts";
import { pairRound } from "./pair.ts";

Deno.serve(serve(async (request) => {
  const admin = serviceClient();
  const identity = supabaseIdentity(admin);
  const staff = await requireStaff(request, identity);
  const body = await readBody(request);
  const eventId = uuidField(body, "eventId");
  return await pairRound(
    admin,
    await requireRunsNight(staff, identity, eventId),
    eventId,
    countField(body, "round", MAX_SWISS_ROUNDS),
    flagField(body, "roundRobin"),
    optionalSectionField(body),
  );
}));
