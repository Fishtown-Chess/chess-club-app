// send-emails: "Send now", the calendar emails that are due.
//
//   POST /functions/v1/send-emails   {}
//
// Organizers and admins. The functions whose writes queue an email (sign-up, save-night) send what
// is due themselves once the write is done; this is for an organizer who wants what is waiting gone
// now, such as an email that failed and is due again. Nothing calls it on the clock. It takes the due emails 20
// at a time until none is left (claim_calendar_emails(), which also keeps to 60 in any 24 hours and
// drops what should no longer go), builds each with packages/rules, sends it through
// Resend's HTTP API from the club's address, and marks it sent, due again later or
// given up (finish_calendar_email()).
//
// With no RESEND_API_KEY function secret it sends nothing and takes nothing, so every email stays
// queued until the key is set; it says so in the log once per instance. Answers
// `{ sent, failed, noKey }`. Refusals: 401 with no token, 403 for a player.
import type { SendEmailsAnswer } from "../../../packages/rules/src/index.ts";
import { requireStaff, serviceClient, supabaseIdentity } from "../_shared/auth.ts";
import { sendQueuedEmails } from "../_shared/emails.ts";
import { serve } from "../_shared/http.ts";

Deno.serve(serve(async (request): Promise<SendEmailsAnswer> => {
  const admin = serviceClient();
  await requireStaff(request, supabaseIdentity(admin));
  return await sendQueuedEmails(admin);
}));
