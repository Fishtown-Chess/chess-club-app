// check-in: an organizer's writes at the door, written for the organizer or admin who asks.
//
//   POST /functions/v1/check-in   { "action": "in", "eventId": "<uuid>", "userId": "<uuid>" }
//   POST /functions/v1/check-in   { "action": "out", "eventId": "<uuid>", "userId": "<uuid>" }
//   POST /functions/v1/check-in   { "action": "move-up", "eventId": "<uuid>", "userId": "<uuid>" }
//   POST /functions/v1/check-in   { "action": "name", "userId": "<uuid>", "name": "Ana Reyes" }
//
// Organizers and admins. These were the browser's own: a row of event_checkins put in or taken out
// for a player, move_up(), and a change to a player's profiles.display_name. An organizer's writes
// now go through a function, and the browser's own version of each is refused. Each is written as
// the caller (check_in_as(), check_out_as(), move_up_as(), rename_player_as()), so the database
// decides as it did: who runs the night, that a banned player stays out, that a night which has
// started checks in rather than moves up, that one member goes by a name. A player's own check-in
// and their own name are not this function's: they are still the browser's writes.
//
// It does not ask first whether the caller runs the night: the database answers that with the
// write, and a tap at the door is one hop shorter for it.
//
// "Move up" queues a "You're in" email for the player moved, which is sent once the move is
// written, without making the organizer wait for it.
//
// Answers `{ changed }`: false when they were checked in already, the check-in was gone already,
// they were no longer waiting, or there was no such profile for the caller to rename. A check-out
// also says `checkedIn`: true with `changed` false when the database kept the check-in from the
// caller. A move up that moved them says `overTheLimit` and `waitingAhead`. Refusals: 401 with no
// token, 403 for a player, 400 for a body that is none of the four, 409 `refused` with the
// database's `sqlState` (42501 for an organizer who does not run the night; FSB01 for a banned
// player; 22023 for a move up once the night has started; 23505 for a name another member has).
import type { CheckInAnswer } from "../../../packages/rules/src/index.ts";
import { requireStaff, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import { sendSoon } from "../_shared/emails.ts";
import { oneOfField, readBody, serve, textField, uuidField } from "../_shared/http.ts";
import { writeAs } from "../_shared/writes.ts";

const ACTIONS = ["in", "out", "move-up", "name"] as const;

Deno.serve(serve(async (request): Promise<CheckInAnswer> => {
  const admin = serviceClient();
  const staff = await requireStaff(request, supabaseIdentity(admin));
  const body = await readBody(request);
  const action = oneOfField(body, "action", ACTIONS);
  const player = uuidField(body, "userId");
  if (action === "name") {
    return await writeAs<CheckInAnswer>(
      "rename_player_as",
      admin.rpc("rename_player_as", { p_actor: staff.userId, p_player: player, p_name: textField(body, "name") }),
    );
  }
  const who = { p_actor: staff.userId, p_event: uuidField(body, "eventId"), p_player: player };
  if (action === "in") return await writeAs<CheckInAnswer>("check_in_as", admin.rpc("check_in_as", who));
  if (action === "out") return await writeAs<CheckInAnswer>("check_out_as", admin.rpc("check_out_as", who));
  const moved = await writeAs<{ moved: boolean; overTheLimit: boolean; waitingAhead: number }>(
    "move_up_as",
    admin.rpc("move_up_as", who),
  );
  if (!moved.moved) return { changed: false };
  // The player moved up is told they have a space.
  await sendSoon(admin);
  return { changed: true, overTheLimit: moved.overTheLimit, waitingAhead: moved.waitingAhead };
}));
