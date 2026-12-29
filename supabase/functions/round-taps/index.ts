// round-taps: an organizer's taps during a round, written for the organizer or admin who asks.
//
//   POST /functions/v1/round-taps   { "action": "bye", "eventId": "<uuid>", "userId": "<uuid>", "round": 3 }
//   POST /functions/v1/round-taps   { "action": "bye-back", "eventId": "<uuid>", "userId": "<uuid>", "round": 3 }
//   POST /functions/v1/round-taps   { "action": "hold", "eventId": "<uuid>", "held": true, "section": 2 }
//   POST /functions/v1/round-taps   { "action": "swap", "first": { "gameId": "<uuid>", "userId": "<uuid>" }, "second": { "gameId": "<uuid>", "userId": "<uuid>" } }
//
// Organizers and admins. These were the browser's own: request_bye() and withdraw_bye() for
// somebody else, a change to a night's hold (events.next_round_held, hold_section_round()) and
// swap_players(). An organizer's writes now go through a function, and the browser's own version of
// each is refused. Each is written as the caller (request_bye_as(), withdraw_bye_as(),
// hold_next_round_as(), swap_players_as()), so the database decides as it did: who runs the night,
// which rounds a bye may be for, which boards may be swapped. A player's own bye is not this
// function's: it is still the browser's call to request_bye() and withdraw_bye().
//
// It does not ask first whether the caller runs the night: the database answers that with the
// write, and a tap during a round is one hop shorter for it. `section` may be left out or null:
// the whole night's next round.
//
// Answers `{ changed }`: false when the bye was there already or was not there to take back, or
// the night was not open or not theirs to hold. Refusals: 401 with no token, 403 for a player, 400
// for a body that is none of the four, 409 `refused` with the database's `sqlState` (42501 for an
// organizer who does not run the night; FSC03, FSC04 and FSC08 for a bye; FSC01 to FSC04 for a swap).
import { MAX_SWISS_ROUNDS, type RoundTapAnswer } from "../../../packages/rules/src/index.ts";
import { requireStaff, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import {
  countField,
  HttpError,
  objectField,
  oneOfField,
  optionalSectionField,
  readBody,
  serve,
  uuidField,
} from "../_shared/http.ts";
import { writeAs } from "../_shared/writes.ts";

const ACTIONS = ["bye", "bye-back", "hold", "swap"] as const;

Deno.serve(serve(async (request): Promise<RoundTapAnswer> => {
  const admin = serviceClient();
  const staff = await requireStaff(request, supabaseIdentity(admin));
  const body = await readBody(request);
  const action = oneOfField(body, "action", ACTIONS);
  if (action === "bye" || action === "bye-back") {
    const bye = {
      p_actor: staff.userId,
      p_event: uuidField(body, "eventId"),
      p_round: countField(body, "round", MAX_SWISS_ROUNDS),
      p_player: uuidField(body, "userId"),
    };
    if (action === "bye") {
      const asked = await writeAs<{ created: boolean }>("request_bye_as", admin.rpc("request_bye_as", bye));
      return { changed: asked.created };
    }
    const taken = await writeAs<{ deleted: boolean }>("withdraw_bye_as", admin.rpc("withdraw_bye_as", bye));
    return { changed: taken.deleted };
  }
  if (action === "hold") {
    // Not flagField(): a hold left out is not a hold let go.
    if (typeof body.held !== "boolean") throw new HttpError("bad-request", "held must be true or false.");
    return await writeAs<RoundTapAnswer>(
      "hold_next_round_as",
      admin.rpc("hold_next_round_as", {
        p_actor: staff.userId,
        p_event: uuidField(body, "eventId"),
        p_held: body.held,
        // The generated types call this not null; it is null for the whole night.
        p_section: (optionalSectionField(body) ?? null) as number,
      }),
    );
  }
  const first = objectField(body, "first");
  const second = objectField(body, "second");
  const swapped = await writeAs<{ swapped: boolean }>(
    "swap_players_as",
    admin.rpc("swap_players_as", {
      p_actor: staff.userId,
      p_first_game: uuidField(first, "gameId"),
      p_first: uuidField(first, "userId"),
      p_second_game: uuidField(second, "gameId"),
      p_second: uuidField(second, "userId"),
    }),
  );
  return { changed: swapped.swapped };
}));
