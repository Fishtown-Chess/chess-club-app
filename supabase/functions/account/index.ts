// account: a player deletes their own account, or keeps it after all.
//
//   POST /functions/v1/account   { "action": "delete", "name": "Ana Able" }
//   POST /functions/v1/account   { "action": "keep" }
//
// Any signed-in member, for their own account and nobody else's: the body names no player, and the
// account is the one the token belongs to. The database decides the rest.
//
// `delete` marks the account for removal 30 days from now (ask_to_remove_account_as()): `name` is
// the player's own name, typed to confirm. Their sign-ups for meetups and seasons to come are taken
// back, so what that queued (a "You're in" email for whoever gets the space) is sent, and every
// session of the account is ended, on every device. Nothing is deleted yet: the daily job in the
// database (remove_accounts_due()) runs remove_player() when the 30 days are up.
//
// `keep` takes the mark off (keep_account_as()). The player signs in again to send it, since
// asking signed them out.
//
// Answers `{ changed, removeAfter }`. For `delete`, `removeAfter` is the day the account goes, and
// `changed` is false when it was marked already (the date is the one there was). For `keep`,
// `removeAfter` is null, and `changed` is false when the account was not marked. Refusals: 401 with
// no token, 400 for a body that is neither, 409 `refused` with the database's `sqlState`: 22023 a
// name that is not theirs, FSA01 an organizer or an admin, FSA02 a banned player, FSC05 a player in
// a meetup that is still open.
import type { AccountAnswer } from "../../../packages/rules/src/index.ts";
import { bearerToken, requireSignedIn, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import { sendSoon } from "../_shared/emails.ts";
import { oneOfField, readBody, serve, textField } from "../_shared/http.ts";
import { writeAs } from "../_shared/writes.ts";
import { askToRemove } from "./account.ts";

const ACTIONS = ["delete", "keep"] as const;

Deno.serve(serve(async (request): Promise<AccountAnswer> => {
  const admin = serviceClient();
  const member = await requireSignedIn(request, supabaseIdentity(admin));
  const body = await readBody(request);
  const action = oneOfField(body, "action", ACTIONS);
  if (action === "keep") {
    const kept = await writeAs<{ changed: boolean }>(
      "keep_account_as",
      admin.rpc("keep_account_as", { p_actor: member.userId }),
    );
    return { changed: kept.changed, removeAfter: null };
  }
  const name = textField(body, "name");
  return await askToRemove(
    {
      ask: (userId, typed) =>
        writeAs<AccountAnswer>(
          "ask_to_remove_account_as",
          admin.rpc("ask_to_remove_account_as", { p_actor: userId, p_confirm_name: typed }),
        ),
      sendDue: () => sendSoon(admin),
      async signOutEverywhere(token) {
        const { error } = await admin.auth.admin.signOut(token, "global");
        if (error) throw error;
      },
    },
    member.userId,
    // requireSignedIn() has just read it.
    bearerToken(request)!,
    name,
  );
}));
