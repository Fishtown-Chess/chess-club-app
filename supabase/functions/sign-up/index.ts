// sign-up: a sign-up for a night or a season, and the calendar email it queues goes out.
//
//   POST /functions/v1/sign-up   { "eventId": "<uuid>", "userId": "<uuid>" }
//   POST /functions/v1/sign-up   { "seasonId": "<uuid>" }
//
// Any signed-in member. With `eventId`, signs `userId` up for the night: a player themselves, or an
// organizer who runs the night anyone. With `seasonId`, signs the caller up for the season, and so for
// each of its open nights still to come. Each is written as the caller, so the database decides as it
// did for the browser: a full night puts them on its waitlist, a ban is refused (`FSB01`), a former
// player and a season that is over too, and its triggers queue the confirmation or the season's
// email. Those, and anything else due, are then sent without making the player wait.
//
// Answers `{ created }`, false when they were signed up already. Refusals: 401 with no token, 400 for
// a body that is neither, 409 `refused` with the database's `sqlState` when it refuses the sign-up.
import type { SignUpAnswer } from "../../../packages/rules/src/index.ts";
import { requireSignedIn, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import { sendSoon } from "../_shared/emails.ts";
import { readBody, serve, uuidField } from "../_shared/http.ts";
import { writeAs } from "../_shared/writes.ts";

Deno.serve(serve(async (request): Promise<SignUpAnswer> => {
  const admin = serviceClient();
  const member = await requireSignedIn(request, supabaseIdentity(admin));
  const body = await readBody(request);
  const written = body.seasonId !== undefined
    ? await writeAs<SignUpAnswer>(
      "sign_up_for_season_as",
      admin.rpc("sign_up_for_season_as", { p_actor: member.userId, p_season: uuidField(body, "seasonId") }),
    )
    : await writeAs<SignUpAnswer>(
      "sign_up_as",
      admin.rpc("sign_up_as", {
        p_actor: member.userId,
        p_event: uuidField(body, "eventId"),
        p_player: uuidField(body, "userId"),
      }),
    );
  await sendSoon(admin);
  return { created: written.created };
}));
