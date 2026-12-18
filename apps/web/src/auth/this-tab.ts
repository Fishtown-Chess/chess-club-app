// What this tab remembers while someone is signing in: the email it is waiting on, and the page
// they were on their way to. It is kept in the tab's sessionStorage, so it survives a reload: a
// phone often throws the tab away while the player is in their mail app and loads it again when
// they come back. It belongs to this tab only, goes when the tab closes, and is never sent
// anywhere.
//
// Every read and write here is allowed to fail. A browser that refuses storage (some private
// modes do) just remembers nothing, and the sign-in screen works as it did before.

const SENT_KEY = "fscc-sign-in-sent";

/** The sign-in email this tab is waiting on: where it went, and when it was asked for. */
export interface SentEmail {
  email: string;
  /** When the newest email was asked for, as Date.now() gives it. Its code replaces every earlier one. */
  sentAt: number;
}

/**
 * How long a tab goes on waiting for an email: the evening. The code in it lasts 15 minutes (the
 * screen says so once that has passed); after this long the tab starts again at the form.
 */
export const SENT_EMAIL_KEPT_MS = 12 * 60 * 60 * 1000;

/** The tab's storage, or null where the browser will not give it. */
function storage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function forget(key: string): void {
  try {
    storage()?.removeItem(key);
  } catch {
    // Nothing was kept, so there is nothing to forget.
  }
}

function isSentEmail(value: unknown): value is SentEmail {
  if (typeof value !== "object" || value === null) return false;
  const { email, sentAt } = value as Partial<Record<keyof SentEmail, unknown>>;
  return typeof email === "string" && email !== "" && typeof sentAt === "number" && Number.isFinite(sentAt);
}

/** Keeps the email this tab is waiting on. A newer one takes the place of the last. */
export function rememberSentEmail(sent: SentEmail): void {
  try {
    storage()?.setItem(SENT_KEY, JSON.stringify(sent));
  } catch {
    // No room, or no storage: the screen still has it until the page is reloaded.
  }
}

/**
 * The email this tab is waiting on, or null when there is none. One asked for longer ago than
 * SENT_EMAIL_KEPT_MS, one dated that far ahead (the phone's clock was changed), and one kept in
 * a shape this code does not know are dropped.
 */
export function sentEmail(now: number): SentEmail | null {
  let kept: string | null;
  try {
    kept = storage()?.getItem(SENT_KEY) ?? null;
  } catch {
    return null;
  }
  if (kept === null) return null;
  try {
    const sent: unknown = JSON.parse(kept);
    if (isSentEmail(sent) && Math.abs(now - sent.sentAt) < SENT_EMAIL_KEPT_MS) return { email: sent.email, sentAt: sent.sentAt };
  } catch {
    // Not JSON: dropped below, like anything else unreadable.
  }
  forget(SENT_KEY);
  return null;
}

/** Signed in, or a different address chosen: the tab is no longer waiting on that email. */
export function forgetSentEmail(): void {
  forget(SENT_KEY);
}

const DESTINATION_KEY = "fscc-sign-in-to";

/**
 * A place inside the app, as the path it was given, or null for anything else. What is kept here
 * is followed after sign-in, so it must never be able to name another site:
 *
 * - it starts with one slash. Two, and a browser reads the rest as a site ("//example.com");
 * - it has no backslash, which a browser reads as a slash, and no tab, line break or space,
 *   which a browser drops before it reads an address, so "/\t/example.com" is "//example.com".
 *   A real path never holds these: the browser writes them as %5C, %09, %20.
 *
 * The front door and the sign-in screen are not destinations: a sign-in lands on the first
 * anyway, and nobody was on their way to the second.
 */
export function insideApp(path: unknown): string | null {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) return null;
  for (const character of path) if (character === "\\" || character <= " ") return null;
  if (path === "/" || /^\/sign-in(?:[/?#]|$)/.test(path)) return null;
  return path;
}

/**
 * Keeps where a signed-out visitor was going when they were sent to sign in, so the sign-in can
 * take them on there. The front door is not kept and does not replace what was: someone sent back
 * to it by a sign-in link that was refused is still on their way to the page they first opened.
 */
export function rememberDestination(path: string): void {
  const inside = insideApp(path);
  if (inside === null) return;
  try {
    storage()?.setItem(DESTINATION_KEY, inside);
  } catch {
    // No room, or no storage: the sign-in lands on the front door, as it always did.
  }
}

/** Where this tab was going when it was sent to sign in, or null. Checked again as it is read. */
export function destination(): string | null {
  try {
    return insideApp(storage()?.getItem(DESTINATION_KEY));
  } catch {
    return null;
  }
}

/** The tab has arrived, or the player signed out: the next sign-in starts at the front door. */
export function forgetDestination(): void {
  forget(DESTINATION_KEY);
}
