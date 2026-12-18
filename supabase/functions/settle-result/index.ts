// settle-result: an organizer's own results and settlements on a night's games.
//
//   POST /functions/v1/settle-result   { "action": "set", "gameId": "<uuid>", "result": "1-0", "seen": { "status": "pending", "result": null } }
//   POST /functions/v1/settle-result   { "action": "reopen", "gameId": "<uuid>", "seen": { "status": "final", "result": "1-0" } }
//   POST /functions/v1/settle-result   { "action": "restore", "gameId": "<uuid>", "result": "0-1" }
//   POST /functions/v1/settle-result   { "action": "stands", "gameId": "<uuid>" }
//   POST /functions/v1/settle-result   { "action": "claim", "claimId": "<uuid>", "upheld": true }
//
// Admins and organizers listed for the night's league. `set` makes a game final at
// `result`, and `reopen` sends it back to no result, each only while the game is still as `seen`
// (the organizer's screen saw it); `restore` is "Undo", putting back the player's report the
// organizer's own result `result` took the place of a moment ago; `stands` is "It stands" on a
// dispute; `claim` upholds or rejects a pending no-show claim. Each is written as the organizer, so
// the database decides as it did for the browser. If the write made the last result of a round
// count, the next round is paired in this same request, as the night's organizer.
//
// Answers `{ changed, nextRound }`: `changed` false when the game or claim was not as seen, or the
// report could not be put back, and nothing was written. Refusals: 401 with no token, 403 for a
// player or an organizer who does not run the night, 404 for a game or claim that isn't there, 409
// `refused` with the database's `sqlState` (`FSR01` for a result a later round was paired on).
import type { SettleResultAnswer } from "../../../packages/rules/src/index.ts";
import { type Client, requireRunsNight, requireStaff, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import {
  flagField,
  HttpError,
  objectField,
  oneOfField,
  optionalOneOfField,
  readBody,
  serve,
  uuidField,
} from "../_shared/http.ts";
import { GAME_RESULTS, pairWhatIsDue, RESULT_STATUSES, writeAs } from "../_shared/writes.ts";

const ACTIONS = ["set", "reopen", "restore", "stands", "claim"] as const;

/** The night a game is in, or a 404. */
async function nightOfGame(admin: Client, gameId: string): Promise<string> {
  const { data, error } = await admin.from("games").select("rounds(event_id)").eq("id", gameId).maybeSingle();
  if (error) throw error;
  const eventId = data?.rounds?.event_id;
  if (!eventId) throw new HttpError("not-found", "No game with that id.");
  return eventId;
}

/** The game a claim is about, or a 404. */
async function gameOfClaim(admin: Client, claimId: string): Promise<string> {
  const { data, error } = await admin.from("no_show_claims").select("game_id").eq("id", claimId).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError("not-found", "No no-show claim with that id.");
  return data.game_id;
}

Deno.serve(serve(async (request): Promise<SettleResultAnswer> => {
  const admin = serviceClient();
  const identity = supabaseIdentity(admin);
  const staff = await requireStaff(request, identity);
  const body = await readBody(request);
  const action = oneOfField(body, "action", ACTIONS);
  const claimId = action === "claim" ? uuidField(body, "claimId") : null;
  const gameId = claimId ? await gameOfClaim(admin, claimId) : uuidField(body, "gameId");
  const organizer = await requireRunsNight(staff, identity, await nightOfGame(admin, gameId));
  const p_actor = organizer.userId;

  let written: { changed?: boolean; restored?: boolean; settled?: boolean; due: unknown };
  if (action === "set" || action === "reopen") {
    const seen = objectField(body, "seen");
    const seenResult = optionalOneOfField(seen, "result", GAME_RESULTS);
    written = await writeAs(
      "set_result_as",
      admin.rpc("set_result_as", {
        p_actor,
        p_game: gameId,
        p_seen_status: oneOfField(seen, "status", RESULT_STATUSES),
        // Sent back to no result, and a game seen with no result, leave the result out: null.
        ...(action === "set" ? { p_result: oneOfField(body, "result", GAME_RESULTS) } : {}),
        ...(seenResult === null ? {} : { p_seen_result: seenResult }),
      }),
    );
  } else if (action === "restore") {
    written = await writeAs(
      "restore_report_as",
      admin.rpc("restore_report_as", { p_actor, p_game: gameId, p_result: oneOfField(body, "result", GAME_RESULTS) }),
    );
  } else if (action === "stands") {
    written = await writeAs("settle_dispute_as", admin.rpc("settle_dispute_as", { p_actor, p_game: gameId }));
  } else {
    if (typeof body.upheld !== "boolean") throw new HttpError("bad-request", "upheld must be true or false.");
    written = await writeAs(
      "settle_claim_as",
      admin.rpc("settle_claim_as", { p_actor, p_claim: claimId!, p_upheld: flagField(body, "upheld") }),
    );
  }
  const changed = written.changed ?? written.restored ?? written.settled ?? false;
  return { changed, nextRound: await pairWhatIsDue(admin, written.due) };
}));
