import { expect, type APIRequestContext } from "@playwright/test";

// The local stack's mail catcher, Mailpit. Every email the local Auth server sends lands here
// instead of going out. `supabase status` shows its address; this is the default.
const MAILPIT_URL = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

export interface Email {
  id: string;
  subject: string;
  html: string;
  text: string;
}

interface Summary {
  ID: string;
  Created: string;
}

/** Every email to `address` in the inbox, the newest first. */
async function emailsTo(request: APIRequestContext, address: string): Promise<Summary[]> {
  const response = await request.get(`${MAILPIT_URL}/api/v1/search`, { params: { query: `to:"${address}"` } });
  expect(response.ok(), `Mailpit answered ${response.status()}`).toBe(true);
  return ((await response.json()) as { messages: Summary[] }).messages;
}

/** The id of the newest email to `address`, or null when there is none. */
export async function newestEmailId(request: APIRequestContext, address: string): Promise<string | null> {
  return (await emailsTo(request, address))[0]?.ID ?? null;
}

/**
 * Waits for the next email to `address` sent after `since`, and returns it. Older emails to the
 * same address, from an earlier run or an earlier step, are passed over, and so are `after` (the
 * newest one before this was asked for) and any older than it.
 */
export async function nextEmail(
  request: APIRequestContext,
  address: string,
  since: Date,
  after: string | null = null,
): Promise<Email> {
  let found: Summary | undefined;
  await expect
    .poll(
      async () => {
        // Mailpit lists the newest first.
        const messages = await emailsTo(request, address);
        const seen = after === null ? -1 : messages.findIndex((message) => message.ID === after);
        const newer = seen === -1 ? messages : messages.slice(0, seen);
        // Its clock and ours are the same machine's, give or take the second it rounds to.
        found = newer.find((message) => new Date(message.Created).getTime() >= since.getTime() - 1000);
        return Boolean(found);
      },
      { message: `an email to ${address}`, timeout: 15_000 },
    )
    .toBe(true);

  const response = await request.get(`${MAILPIT_URL}/api/v1/message/${found!.ID}`);
  expect(response.ok()).toBe(true);
  const message = (await response.json()) as { ID: string; Subject: string; HTML: string; Text: string };
  return { id: message.ID, subject: message.Subject, html: message.HTML, text: message.Text };
}

// Readers for what is in a sign-in email: the link, and the six-digit code.

/** The sign-in link: the first link in the email. */
export function signInLink(email: Email): string {
  const href = /href="([^"]+)"/.exec(email.html)?.[1];
  if (!href) throw new Error(`No link in the email "${email.subject}"`);
  // The HTML escapes the ampersands between the link's parameters.
  return href.replaceAll("&amp;", "&");
}

/** The six-digit code, from the subject: "Your sign-in code is 123456". */
export function signInCode(email: Email): string {
  const code = /\b(\d{6})\b/.exec(email.subject)?.[1];
  if (!code) throw new Error(`No code in the email "${email.subject}"`);
  return code;
}
