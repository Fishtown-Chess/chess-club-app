// people: a role, a ban and a concern, written for the admin or organizer who asks.
//
//   POST /functions/v1/people   { "action": "role", "userId": "<uuid>", "organizer": true }
//   POST /functions/v1/people   { "action": "ban", "userId": "<uuid>", "reason": "...", "rule": "no-outside-help", "endsAt": "2026-12-09T05:00:00Z" }
//   POST /functions/v1/people   { "action": "lift", "banId": "<uuid>" }
//   POST /functions/v1/people   { "action": "concern", "userId": "<uuid>", "note": "..." }
//
// Organizers and admins. These were the browser's own writes to roles, player_bans and
// player_concerns; an organizer's and an admin's writes now go through a function,
// and the browser's write to those tables is refused. Each is written as the caller
// (set_organizer_as(), ban_player_as(), lift_ban_as(), raise_concern_as()), so the database decides
// as it did: only an admin changes a role or bans, an organizer or an admin raises a concern, and
// who did it and when are the database's to write. `rule` and `endsAt` may be left out or null: no
// rule named, and a ban until it is lifted.
//
// A ban takes the player off the nights to come, which moves their waitlists on, so what that
// queued (a "You're in" email) is sent once the ban is written.
//
// Answers `{ changed }`: false when the role was not at the role the change starts from, or there
// was no such ban for them to lift. Refusals: 401 with no token, 403 for a player, 400 for a body
// that is none of the four, 409 `refused` with the database's `sqlState` (42501 for an organizer
// who tries what only an admin may; FSB02 and FSB03 for a ban that cannot be made or lifted).
import type { PeopleAnswer } from "../../../packages/rules/src/index.ts";
import { requireStaff, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import { sendSoon } from "../_shared/emails.ts";
import { flagField, HttpError, oneOfField, readBody, serve, uuidField } from "../_shared/http.ts";
import { writeAs } from "../_shared/writes.ts";

const ACTIONS = ["role", "ban", "lift", "concern"] as const;

/** A field that has to be words. */
function textField(body: Record<string, unknown>, name: string): string {
  const value = body[name];
  if (typeof value !== "string") throw new HttpError("bad-request", `${name} must be text.`);
  return value;
}

/** A field that may be left out or null, and is words when it is there. */
function optionalTextField(body: Record<string, unknown>, name: string): string | null {
  const value = body[name];
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new HttpError("bad-request", `${name} must be text, or left out.`);
  return value;
}

Deno.serve(serve(async (request): Promise<PeopleAnswer> => {
  const admin = serviceClient();
  const staff = await requireStaff(request, supabaseIdentity(admin));
  const body = await readBody(request);
  const action = oneOfField(body, "action", ACTIONS);
  if (action === "role") {
    return await writeAs<PeopleAnswer>(
      "set_organizer_as",
      admin.rpc("set_organizer_as", {
        p_actor: staff.userId,
        p_player: uuidField(body, "userId"),
        p_organizer: flagField(body, "organizer"),
      }),
    );
  }
  if (action === "ban") {
    const answer = await writeAs<PeopleAnswer>(
      "ban_player_as",
      admin.rpc("ban_player_as", {
        p_actor: staff.userId,
        p_player: uuidField(body, "userId"),
        p_reason: textField(body, "reason"),
        // The generated types call these two not null; each is null for none.
        p_rule: optionalTextField(body, "rule") as string,
        p_ends_at: optionalTextField(body, "endsAt") as string,
      }),
    );
    // The ban took them off the nights to come: whoever got their space is told.
    await sendSoon(admin);
    return answer;
  }
  if (action === "lift") {
    return await writeAs<PeopleAnswer>(
      "lift_ban_as",
      admin.rpc("lift_ban_as", { p_actor: staff.userId, p_ban: uuidField(body, "banId") }),
    );
  }
  return await writeAs<PeopleAnswer>(
    "raise_concern_as",
    admin.rpc("raise_concern_as", {
      p_actor: staff.userId,
      p_player: uuidField(body, "userId"),
      p_note: textField(body, "note"),
    }),
  );
}));
