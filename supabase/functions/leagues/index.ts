// leagues: a season, or a league with who runs it, saved for the organizer or admin who asks
//.
//
//   POST /functions/v1/leagues   { "action": "season", "name": "Winter 2027", "leagueId": "<uuid>", "startsOn": "2027-01-07", "endsOn": "2027-03-25", "format": "swiss" }
//   POST /functions/v1/leagues   { "action": "season", "seasonId": "<uuid>", "name": "...", "startsOn": "...", "endsOn": "..." }
//   POST /functions/v1/leagues   { "action": "league", "name": "Juniors", "place": "The back room", "description": null, "organizers": ["<uuid>"] }
//   POST /functions/v1/leagues   { "action": "league", "leagueId": "<uuid>", "name": "...", "place": null, "description": null, "organizers": [] }
//
// Organizers and admins. These were the browser's own writes to seasons, leagues and
// league_organizers; an organizer's and an admin's writes go through a
// function, and the browser's write to those tables is refused. Each is written as the caller
// (save_season_as(), save_league_as()), so the database decides as it did: a league's organizers
// and the admins save its seasons and change it, only an admin makes a league, and only an
// organizer or admin is listed as running one.
//
// A season with `seasonId` is changed, without it made. `leagueId` and `format` may be left out or
// null: a new season is then in the only league and Swiss, a changed one keeps what it has. A
// league with `leagueId` is changed, without it made; its list of organizers becomes `organizers`
// in the same transaction, so a league is never saved with half of what the form said.
//
// Answers a season with `{ seasonId, changed }` and a league with `{ changed, league }`: `changed`
// is false when the database gave the caller no such season or league to change, and then nothing
// was written. Refusals: 401 with no token, 403 for a player, 400 for a body that is neither, 409
// `refused` with the database's `sqlState` (42501 for a season in a league the caller does not
// run, a league made by an organizer, or a player listed as running one).
import type { LeagueAnswer, SeasonAnswer } from "../../../packages/rules/src/index.ts";
import { requireStaff, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import {
  oneOfField,
  optionalOneOfField,
  optionalTextField,
  optionalUuidField,
  readBody,
  serve,
  textField,
  uuidListField,
} from "../_shared/http.ts";
import { writeAs } from "../_shared/writes.ts";

const ACTIONS = ["season", "league"] as const;
/** What a season can be. A casual night is in no season. */
const SEASON_FORMATS = ["swiss", "ladder"] as const;

Deno.serve(serve(async (request): Promise<SeasonAnswer | LeagueAnswer> => {
  const admin = serviceClient();
  const staff = await requireStaff(request, supabaseIdentity(admin));
  const body = await readBody(request);
  const action = oneOfField(body, "action", ACTIONS);
  if (action === "season") {
    return await writeAs<SeasonAnswer>(
      "save_season_as",
      admin.rpc("save_season_as", {
        p_actor: staff.userId,
        // The generated types call these three not null; each is null for none.
        p_season: optionalUuidField(body, "seasonId") as string,
        p_name: textField(body, "name"),
        p_league: optionalUuidField(body, "leagueId") as string,
        // Days, YYYY-MM-DD: the database reads them, and refuses what is not a day.
        p_starts_on: textField(body, "startsOn"),
        p_ends_on: textField(body, "endsOn"),
        p_format: optionalOneOfField(body, "format", SEASON_FORMATS) as (typeof SEASON_FORMATS)[number],
      }),
    );
  }
  return await writeAs<LeagueAnswer>(
    "save_league_as",
    admin.rpc("save_league_as", {
      p_actor: staff.userId,
      // The generated types call these three not null; each is null for none.
      p_league: optionalUuidField(body, "leagueId") as string,
      p_name: textField(body, "name"),
      p_place: optionalTextField(body, "place") as string,
      p_description: optionalTextField(body, "description") as string,
      p_organizers: uuidListField(body, "organizers"),
    }),
  );
}));
