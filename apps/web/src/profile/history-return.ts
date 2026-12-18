// Coming back to the games from a night opened in them. The profile is
// fetched again when the player comes back, so the page is one line tall at first and the browser
// cannot put it back where it was: the player lands at the top, a long way above the night they
// opened. So the night's link remembers where it sat on the screen, for that one entry in the tab's
// history, and the games put it back there once everything above them has arrived.
//
// Kept for the tab only (sessionStorage), by the history entry's key, so a new visit to the profile
// starts at the top as before, and only Back (or a reload) to that same entry finds it.

const PREFIX = "fscc:history-return:";

/** Which night's link was followed, and how far down the screen it was, in CSS pixels. */
export interface HistoryReturn {
  nightId: string;
  top: number;
}

/** A browser that keeps nothing (a private window that refuses storage) just lands at the top. */
function storage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function rememberReturn(entry: string, back: HistoryReturn): void {
  try {
    storage()?.setItem(PREFIX + entry, JSON.stringify(back));
  } catch {
    // Full or refused: the player lands at the top, as before.
  }
}

/** What the entry remembered, if anything. Anything unreadable is nothing. */
export function readReturn(entry: string): HistoryReturn | null {
  try {
    const saved: unknown = JSON.parse(storage()?.getItem(PREFIX + entry) ?? "null");
    if (typeof saved !== "object" || saved === null) return null;
    const { nightId, top } = saved as Record<string, unknown>;
    return typeof nightId === "string" && typeof top === "number" && Number.isFinite(top) ? { nightId, top } : null;
  } catch {
    return null;
  }
}

/** Once the link is back in its place, the entry forgets it: the next visit starts at the top. */
export function forgetReturn(entry: string): void {
  try {
    storage()?.removeItem(PREFIX + entry);
  } catch {
    // Nothing to do.
  }
}
