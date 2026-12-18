// unpair-round: take back the latest round of a night while nobody has played on it.
//
//   POST /functions/v1/unpair-round   { "eventId": "<uuid>", "round": 2 }
//   POST /functions/v1/unpair-round   { "eventId": "<uuid>", "round": 3, "section": 1 }
//
// Admins, and organizers listed for the night's league. Deletes the round if it is the latest one and none of its games has
// a result, a report or a no-show claim (the bye's point does not count), so an organizer can add a
// late arrival and pair again. On a night in two rating sections each section has
// rounds of its own from round 2, so `section` names whose latest round goes; round 1 is both
// sections', and goes only while neither has paired round 2. Asking again once it is gone answers
// `deleted: false`. Refusals: 400 `bad-request` for a section on a night of one section, or none
// from round 2 of a night in sections; 409 `cannot-unpair` with the `boards` that have started, 409
// `wrong-round` with the `latestRound`.
import { MAX_SWISS_ROUNDS } from "../../../packages/rules/src/index.ts";
import { requireRunsNight, requireStaff, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import { countField, optionalSectionField, readBody, serve, uuidField } from "../_shared/http.ts";
import { unpairRound } from "./unpair.ts";

Deno.serve(serve(async (request) => {
  const admin = serviceClient();
  const identity = supabaseIdentity(admin);
  const staff = await requireStaff(request, identity);
  const body = await readBody(request);
  const eventId = uuidField(body, "eventId");
  const caller = await requireRunsNight(staff, identity, eventId);
  return await unpairRound(
    admin,
    caller,
    eventId,
    countField(body, "round", MAX_SWISS_ROUNDS),
    optionalSectionField(body),
  );
}));
