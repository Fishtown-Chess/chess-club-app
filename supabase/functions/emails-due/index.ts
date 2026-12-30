// emails-due: sends the calendar emails that are due, after a write the browser made itself.
//
//   POST /functions/v1/emails-due   {}
//
// Any signed-in member. Most writes that queue a calendar email go through a function that sends it
// (sign-up, save-night, and check-in for an organizer's "Move up"). A few of the browser's own
// writes can queue one for somebody else: a sign-up taken back, "Can't make it" and leaving a season
// each move the waitlist, and the player who gets the space is sent a "You're in" email. The web app calls this
// straight after such a write, so that email goes at once and does not wait for the club's next
// sign-up.
//
// It decides nothing: the database queued what is due and keeps the limits (60 in any 24 hours), and
// this only asks for the send that would happen anyway, without making the caller wait for it. So
// it is safe for any member to call, as often as they like, and it tells them nothing about the
// queue. If it is never called, the email goes with the next send, as a failed one does.
//
// Answers `{}`. Refusals: 401 with no token.
import { requireSignedIn, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import { sendSoon } from "../_shared/emails.ts";
import { serve } from "../_shared/http.ts";

Deno.serve(serve(async (request): Promise<Record<string, never>> => {
  const admin = serviceClient();
  await requireSignedIn(request, supabaseIdentity(admin));
  await sendSoon(admin);
  return {};
}));
