// save-night: an organizer makes a night, changes it on its form, opens or cancels it, or deletes
// it while it is a draft, and the calendar emails that queues go out.
//
//   POST /functions/v1/save-night   { "night": { "name": "...", "format": "swiss", "starts_at": "...", ... } }
//   POST /functions/v1/save-night   { "eventId": "<uuid>", "changes": { "starts_at": "..." }, "from": ["draft", "open"] }
//   POST /functions/v1/save-night   { "eventId": "<uuid>", "deleteDraft": true }
//
// Organizers and admins. Without `eventId` it makes a night from `night`, the form's columns of
// `events` (a draft unless it says otherwise); the database decides whose league it may be in. With
// `eventId`, for one who runs the night, it writes `changes`, the same columns, if
// the night is still in one of the states in `from` (the state the organizer's screen saw). Each is
// written as the organizer, so the database decides as it did for the browser, and its triggers
// queue the emails a move or a cancellation sends. Those, and anything else due,
// are then sent without making the organizer wait. With `deleteDraft`, for one who runs the night,
// it deletes the night if it is still a draft: nobody has seen a draft, so nothing is sent
// about it, and a night opened meanwhile is left.
//
// Answers `{ eventId, changed }`: `changed` false when the night was no longer in one of `from` (or
// no longer a draft, for a deletion), or the organizer may not change it, and nothing was written. Refusals: 401 with no token, 403 for a
// player or an organizer who does not run the night, 400 for a body that is not one of the two, 409
// `refused` with the database's `sqlState` when it refuses the write.
import type { SaveNightAnswer } from "../../../packages/rules/src/index.ts";
import type { Json } from "../../../apps/web/src/lib/database.types.ts";
import { requireRunsNight, requireStaff, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import { sendSoon } from "../_shared/emails.ts";
import { flagField, listField, objectField, readBody, serve, uuidField } from "../_shared/http.ts";
import { EVENT_STATUSES, writeAs } from "../_shared/writes.ts";

Deno.serve(serve(async (request): Promise<SaveNightAnswer> => {
  const admin = serviceClient();
  const identity = supabaseIdentity(admin);
  const staff = await requireStaff(request, identity);
  const body = await readBody(request);
  let answer: SaveNightAnswer;
  if (body.eventId === undefined) {
    const night = objectField(body, "night") as Json;
    const eventId = await writeAs<string>(
      "create_night_as",
      admin.rpc("create_night_as", { p_actor: staff.userId, p_night: night }),
    );
    answer = { eventId, changed: true };
  } else if (flagField(body, "deleteDraft")) {
    const eventId = uuidField(body, "eventId");
    const organizer = await requireRunsNight(staff, identity, eventId);
    const written = await writeAs<{ changed: boolean }>(
      "delete_draft_as",
      admin.rpc("delete_draft_as", { p_actor: organizer.userId, p_event: eventId }),
    );
    answer = { eventId, changed: written.changed };
  } else {
    const eventId = uuidField(body, "eventId");
    const organizer = await requireRunsNight(staff, identity, eventId);
    const written = await writeAs<{ changed: boolean }>(
      "update_night_as",
      admin.rpc("update_night_as", {
        p_actor: organizer.userId,
        p_event: eventId,
        p_changes: objectField(body, "changes") as Json,
        p_from: listField(body, "from", EVENT_STATUSES),
      }),
    );
    answer = { eventId, changed: written.changed };
  }
  await sendSoon(admin);
  return answer;
}));
