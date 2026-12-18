// unsubscribe: the one-click link at the foot of every calendar email.
//
//   GET  /functions/v1/unsubscribe?token=<link token>   a page with one button; changes nothing
//   POST /functions/v1/unsubscribe?token=<link token>   turns the player's calendar emails off
//
// Public: it works signed out, so the token in the address is the only check (`verify_jwt = false`
// in config.toml). The POST is the button on the page, a form with the token, and a mail app's own
// "Unsubscribe" (RFC 8058: `List-Unsubscribe-Post: List-Unsubscribe=One-Click`), and sets
// profiles.calendar_emails to false through unsubscribe_calendar_emails(). Doing it twice is fine.
// A token that is nobody's gets a 404 page; any other method a 405.
import { serviceClient } from "../_shared/auth.ts";
import { readClub } from "../_shared/club.ts";
import { unsubscribeResponse } from "./page.ts";

const admin = serviceClient();

Deno.serve(async (request) => {
  try {
    const club = await readClub(admin);
    return await unsubscribeResponse(request, async (token) => {
      const { data, error } = await admin.rpc("unsubscribe_calendar_emails", { p_token: token });
      if (error) throw error;
      return data === true;
    }, club);
  } catch (error) {
    console.error(error);
    return new Response("Something went wrong on the server.\n", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
});
