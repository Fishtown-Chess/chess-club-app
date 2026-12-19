// casual-night: an organizer pairs a casual night's one round, or closes it, and makes an organizer's taps at a social meetup that keeps finding games.
//
//   POST /functions/v1/casual-night   { "eventId": "<uuid>", "action": "pair" }
//   POST /functions/v1/casual-night   { "eventId": "<uuid>", "action": "close" }
//   POST /functions/v1/casual-night   { "eventId": "<uuid>", "action": "find_for", "playerId": "<uuid>" }
//   POST /functions/v1/casual-night   { "eventId": "<uuid>", "action": "drop", "playerId": "<uuid>" }
//   POST /functions/v1/casual-night   { "eventId": "<uuid>", "action": "end", "gameId": "<uuid>" }
//   POST /functions/v1/casual-night   { "eventId": "<uuid>", "action": "seat", "board": 7, "playerId": "<uuid>", "withId": "<uuid>" }
//   POST /functions/v1/casual-night   { "eventId": "<uuid>", "action": "mark", "board": 14 }
//   POST /functions/v1/casual-night   { "eventId": "<uuid>", "action": "free", "board": 14 }
//   POST /functions/v1/casual-night   { "eventId": "<uuid>", "action": "undo", "tapId": "<uuid>" }
//
// Organizers and admins who run the night. These were the browser's own calls to
// pair_casual_night() and close_casual_night(); an organizer's writes now go through
// a function, and the browser's call to either is refused. Each is written as the caller
// (pair_casual_night_as(), close_casual_night_as()), so the database decides as it did: who runs
// the night, that it is an open casual one (`FSK01`), and that two are checked in to pair (`FSK02`).
// The every-minute job that pairs a casual night at its start and closes it four hours later is
// the database's own and does not come through here.
//
// The six taps are casual_organizer_tap_as()'s, named as it names them: find a game for a player,
// take them out of the line, end a game, seat a player with the one waiting at a board (named too,
// so the tap is refused once someone else waits there), mark a board in use without the app, and
// free it again. The database holds the rule and refuses a tap that
// does not fit the room (`FSK07`), a meetup that is not finding games (`FSK03`) and a player who is
// not checked in (`FSK04`). "undo" takes one of the caller's own taps back (take_back_tap_as()),
// for 30 seconds and only while nobody it moved has moved again (`FSK05`).
//
// Answers `{ eventId, changed }`: `changed` is false when it had its round already, or was closed
// already, when a tap found the room already as it would leave it, or when the tap was taken back
// already. A tap's answer also has `tap`, the id "undo" takes, or null when nothing changed.
// Refusals: 401 with no token, 403 for a player or an organizer who does not run the night, 400
// for a body that names no night or action or leaves out what its action needs, 409 `refused` with
// the database's `sqlState`.
import type { CasualNightAnswer } from "../../../packages/rules/src/index.ts";
import { requireRunsNight, requireStaff, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import { countField, oneOfField, readBody, serve, uuidField } from "../_shared/http.ts";
import { writeAs } from "../_shared/writes.ts";

/** An organizer's taps on the room, as casual_organizer_tap_as() names them. */
const TAPS = ["find_for", "drop", "end", "seat", "mark", "free"] as const;
const ACTIONS = ["pair", "close", ...TAPS, "undo"] as const;
type Tap = typeof TAPS[number];
const isTap = (action: string): action is Tap => (TAPS as readonly string[]).includes(action);

/** The most boards a night can have (events_boards_for_a_casual_night). */
const MAX_BOARDS = 99;

Deno.serve(serve(async (request): Promise<CasualNightAnswer> => {
  const admin = serviceClient();
  const identity = supabaseIdentity(admin);
  const staff = await requireStaff(request, identity);
  const body = await readBody(request);
  const eventId = uuidField(body, "eventId");
  const action = oneOfField(body, "action", ACTIONS);
  await requireRunsNight(staff, identity, eventId);
  if (action === "pair") {
    const paired = await writeAs<{ paired: boolean }>(
      "pair_casual_night_as",
      admin.rpc("pair_casual_night_as", { p_actor: staff.userId, p_event: eventId }),
    );
    return { eventId, changed: paired.paired };
  }
  if (action === "undo") {
    const undone = await writeAs<{ taken_back: boolean }>(
      "take_back_tap_as",
      admin.rpc("take_back_tap_as", { p_actor: staff.userId, p_tap: uuidField(body, "tapId") }),
    );
    return { eventId, changed: undone.taken_back };
  }
  if (isTap(action)) {
    const onBoard = action === "seat" || action === "mark" || action === "free";
    const forPlayer = action === "find_for" || action === "drop" || action === "seat";
    const made = await writeAs<{ tap: string | null }>(
      "casual_organizer_tap_as",
      admin.rpc("casual_organizer_tap_as", {
        p_actor: staff.userId,
        p_event: eventId,
        p_action: action,
        ...(onBoard ? { p_board: countField(body, "board", MAX_BOARDS) } : {}),
        ...(forPlayer ? { p_player: uuidField(body, "playerId") } : {}),
        ...(action === "end" ? { p_game: uuidField(body, "gameId") } : {}),
        ...(action === "seat" ? { p_with: uuidField(body, "withId") } : {}),
      }),
    );
    return { eventId, changed: made.tap !== null, tap: made.tap };
  }
  const closed = await writeAs<{ closed: boolean }>(
    "close_casual_night_as",
    admin.rpc("close_casual_night_as", { p_actor: staff.userId, p_event: eventId }),
  );
  return { eventId, changed: closed.closed };
}));
