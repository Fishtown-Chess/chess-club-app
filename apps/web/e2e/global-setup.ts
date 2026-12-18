import { request } from "@playwright/test";
import { nextEmail } from "./mailbox";
import { SUBJECT } from "./signing-in";

// The local Auth server starts out sending its built-in sign-in email ("Your sign-in link", with no
// code) and loads the club's templates a few seconds later: its log says "reloaded template type".
// A test that asks for an email in that gap gets the wrong subject and no code. CI usually misses
// the gap while the app builds, and sometimes doesn't: it failed a pull request.
// So before any test runs, wait until a sign-in email comes out as the club's.

// A seeded player no test signs in as, so these emails get in no test's way. No account is made.
const ADDRESS = "zoe.whitfield@example.com";
const GIVE_UP_AFTER = 90_000;
// Auth sends one email per address per second (`max_frequency` in supabase/config.toml).
const BETWEEN_TRIES = 2_000;

export default async function waitForTheClubsEmails() {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  // Without the local stack's settings the tests that sign in skip, and there is nothing to wait for.
  if (!url || !key) return;

  const api = await request.newContext();
  try {
    const giveUp = Date.now() + GIVE_UP_AFTER;
    for (;;) {
      const since = new Date();
      const asked = await api.post(`${url}/auth/v1/otp`, {
        headers: { apikey: key },
        data: { email: ADDRESS, create_user: false },
      });
      if (!asked.ok()) {
        throw new Error(
          `The local Auth server answered ${asked.status()} when asked for a sign-in email to ${ADDRESS}: ${await asked.text()}. ` +
            "Is the seed loaded? Run `supabase db reset`.",
        );
      }
      const email = await nextEmail(api, ADDRESS, since);
      if (SUBJECT.test(email.subject)) return;
      if (Date.now() > giveUp) {
        throw new Error(
          `The local Auth server is still sending its built-in email ("${email.subject}") ${GIVE_UP_AFTER / 1000} seconds on. ` +
            "Check [auth.email.template] in supabase/config.toml and the files in supabase/templates/.",
        );
      }
      await new Promise((resolve) => setTimeout(resolve, BETWEEN_TRIES));
    }
  } finally {
    await api.dispose();
  }
}
