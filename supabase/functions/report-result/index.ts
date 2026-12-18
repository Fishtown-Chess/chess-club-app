// report-result: a player reports their own game's result.
//
//   POST /functions/v1/report-result   { "gameId": "<uuid>", "result": "1-0" }
//
// Any signed-in member; the database decides who may report what, as it did for the browser's
// insert: one of the game's two players, a game with no result yet, on a night that is open. The
// report is final at once. If it was the last result of its round to count, the
// next round is paired in this same request, as the night's organizer, unless the
// night or section is held, starts its rounds by hand, or has played its last planned round.
//
// Answers `{ gameId, nextRound }`: `nextRound` null when the report finished no round, otherwise
// whether that round was paired and, if not, why (see `NextRoundAfterWrite`). Refusals: 401 with no
// token, 400 for a body that does not say a game and a result, 409 `refused` with the database's
// `sqlState` when it refuses the report.
import type { ReportResultAnswer } from "../../../packages/rules/src/index.ts";
import { requireSignedIn, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import { oneOfField, readBody, serve, uuidField } from "../_shared/http.ts";
import { GAME_RESULTS, pairWhatIsDue, writeAs } from "../_shared/writes.ts";

Deno.serve(serve(async (request): Promise<ReportResultAnswer> => {
  const admin = serviceClient();
  const member = await requireSignedIn(request, supabaseIdentity(admin));
  const body = await readBody(request);
  const gameId = uuidField(body, "gameId");
  const result = oneOfField(body, "result", GAME_RESULTS);
  const written = await writeAs<{ due: unknown }>(
    "report_result_as",
    admin.rpc("report_result_as", { p_actor: member.userId, p_game: gameId, p_result: result }),
  );
  return { gameId, nextRound: await pairWhatIsDue(admin, written.due) };
}));
