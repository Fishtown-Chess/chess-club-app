// casual-night: an organizer pairs a casual night's one round, or closes it.
//
//   POST /functions/v1/casual-night   { "eventId": "<uuid>", "action": "pair" }
//   POST /functions/v1/casual-night   { "eventId": "<uuid>", "action": "close" }
//
// Organizers and admins who run the night. These were the browser's own calls to
// pair_casual_night() and close_casual_night(); an organizer's writes now go through
// a function, and the browser's call to either is refused. Each is written as the caller
// (pair_casual_night_as(), close_casual_night_as()), so the database decides as it did: who runs
// the night, that it is an open casual one (`FSK01`), and that two are checked in to pair (`FSK02`).
// The every-minute job that pairs a casual night at its start and closes it four hours later is
// the database's own and does not come through here.
//
// Answers `{ eventId, changed }`: `changed` is false when it had its round already, or was closed
// already. Refusals: 401 with no token, 403 for a player or an organizer who does not run the
// night, 400 for a body that names no night or action, 409 `refused` with the database's `sqlState`.
import type { CasualNightAnswer } from "../../../packages/rules/src/index.ts";
import { requireRunsNight, requireStaff, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import { oneOfField, readBody, serve, uuidField } from "../_shared/http.ts";
import { writeAs } from "../_shared/writes.ts";

const ACTIONS = ["pair", "close"] as const;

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
  const closed = await writeAs<{ closed: boolean }>(
    "close_casual_night_as",
    admin.rpc("close_casual_night_as", { p_actor: staff.userId, p_event: eventId }),
  );
  return { eventId, changed: closed.closed };
}));
