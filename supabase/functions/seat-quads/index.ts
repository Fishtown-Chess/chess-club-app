// seat-quads: seat a Ladder night's quads, or take the seating back.
//
//   POST /functions/v1/seat-quads   { "eventId": "<uuid>" }
//   POST /functions/v1/seat-quads   { "eventId": "<uuid>", "undo": true }
//
// Admins, and organizers listed for the night's league. Seats an open Ladder night's checked-in players into quads from the
// season's ladder, newcomers (everyone, on the season's first night) joining it by club rating,
// and writes every game of every quad at once, in the night's rounds. Answers with the quads and
// their games; asking again once seated answers with them and changes nothing. With `undo`, takes
// the seating back while nobody has played, and newcomers leave the ladder again; asking once it is
// gone answers `deleted: false`. Refusals: 409 `cannot-seat` with the `blockers`, 409
// `cannot-unseat` with the `games` that have started or the night's `status`. See
// supabase/README.md.
import { requireRunsNight, requireStaff, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import { flagField, readBody, serve, uuidField } from "../_shared/http.ts";
import { seatQuads, unseatQuads } from "./seat.ts";

Deno.serve(serve(async (request) => {
  const admin = serviceClient();
  const identity = supabaseIdentity(admin);
  const staff = await requireStaff(request, identity);
  const body = await readBody(request);
  const eventId = uuidField(body, "eventId");
  const caller = await requireRunsNight(staff, identity, eventId);
  return flagField(body, "undo") ? await unseatQuads(admin, caller, eventId) : await seatQuads(admin, caller, eventId);
}));
