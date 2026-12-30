// Whether the player still has to say they're coming to tonight's night, for the strip under
// the header and the dot on Tonight, so a player who made an account but never tapped "Count me in" is
// pulled back to it.
import { createContext, useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { useAuth } from "../auth/auth";
import { isSuspended } from "../bans/bans";
import { phaseOf, type EventStore, type Night, type Tonight } from "../events/events";
import { yourSpace } from "../events/spaces";
import { needsProfile } from "../profile/profile";
import { needsAgreement } from "../terms/terms";

/**
 * Whether the player still has to say they're coming: the night is open, check-in hasn't opened
 * yet, and they have neither counted in nor been checked in early. Once check-in opens the Tonight
 * screen's "Check in" is the way in, so nothing nags then. On a night with a limit a player
 * on the waitlist has said they're coming: they wait for a space, which is nothing for them to do,
 * so they are not asked again. The waitlist is not among the attendees, so ask the spaces. A player
 * who said they can't make it has answered too, and is not asked again that night:
 * the card says so, with a way to change their mind.
 */
export function notOnList(tonight: Tonight, userId: string, now: Date): boolean {
  if (tonight.night.status !== "open" || phaseOf(tonight.night, now) !== "before-checkin") return false;
  if (tonight.notComing) return false;
  if (tonight.spaces) {
    const yours = yourSpace(tonight, userId).kind;
    return yours === "room" || yours === "full";
  }
  const mine = tonight.attendees.find((person) => person.userId === userId);
  return !mine?.signedUp && !mine?.checkedIn;
}

/** The card's sentence for a player not on the list, on a night with room or none to count. */
export const NOT_ON_THE_LIST = "You're not on the list for this meetup yet. Are you coming?";

/** What a player not on the list is asked to tap. On a full night, saying they're coming joins the waitlist. */
export type ListAsk = "Count me in" | "Join the waitlist";

export function listAsk(tonight: Tonight, userId: string): ListAsk {
  return tonight.spaces && yourSpace(tonight, userId).kind === "full" ? "Join the waitlist" : "Count me in";
}

/** Tonight calls this after counting in or out, so the strip and the dot catch up at once. */
export const RecheckList = createContext<() => void>(() => {});

/**
 * Tonight hands each of its own looks at the night here (it looks every twenty seconds while it is
 * up), so on its page the strip and the dot need no look of their own.
 */
export const ShareTonight = createContext<(tonight: Tonight | null) => void>(() => {});

/**
 * How long a look at the night answers for the strip and the dot on the pages after it. Each page
 * change used to look again, some thirteen requests a tap on a crowded bar's wifi, most of them
 * while it could only say no. Whether the player still has to say they're coming
 * is worked out from the look on every page, by the clock, so check-in opening needs no new look;
 * a look the player's own tap made stale is never kept, as Tonight asks again after it.
 */
const LIST_FRESH_MS = 60_000;

/** The last look at the night, for whom, and when it came back (by Date.now). */
interface Seen {
  userId: string;
  tonight: Tonight | null;
  at: number;
}

/**
 * The night the player isn't on the list for, or null, and what they are asked to tap. Looked at
 * when a page opens if the last look is more than a minute old, never on Tonight's page, whose own
 * looks are shared (`share`), and at once whenever Tonight says the list changed (`recheck`).
 * `looking` false (the organizer's pages, which show neither) looks at nothing.
 */
export function useNotOnList(
  events: EventStore | null,
  looking = true,
): { night: Night | null; ask: ListAsk; recheck: () => void; share: (tonight: Tonight | null) => void } {
  const { state } = useAuth();
  const session = state.status === "signed-in" ? state.session : null;
  const userId = session?.user.id ?? null;
  // A new account choosing its name has one thing to do first, and so has a player
  // asked to agree to the rules and terms again. A suspended player can't come. The
  // header hides its links for all three, and the strip and the dot go with them.
  const named = Boolean(
    session?.profile &&
      !needsProfile(session.profile, session.user.id) &&
      !needsAgreement(session.profile, session.user.id) &&
      !isSuspended(session.suspended, new Date()) &&
      // Nor an account on its way out, which the database signs up for nothing.
      !session.leaving,
  );
  const { pathname } = useLocation();
  const [seen, setSeen] = useState<Seen | null>(null);
  // The same, for the effect to judge freshness by without running again each time it changes.
  const last = useRef<Seen | null>(null);
  // Each look takes the next number, and a shared look one too: only the newest is kept, so a slow
  // look from before a tap never puts back what the tap changed.
  const newest = useRef(0);
  const [asked, setAsked] = useState(0);
  const answered = useRef(0);
  const recheck = useCallback(() => setAsked((before) => before + 1), []);
  const keep = useCallback((next: Seen | null) => {
    last.current = next;
    setSeen(next);
  }, []);
  const share = useCallback(
    (tonight: Tonight | null) => {
      if (!userId) return;
      newest.current += 1;
      keep({ userId, tonight, at: Date.now() });
    },
    [userId, keep],
  );
  const active = Boolean(events && userId && named);
  useEffect(() => {
    if (!events || !userId || !named || !looking) return;
    const asking = asked !== answered.current;
    answered.current = asked;
    const fresh = last.current?.userId === userId && Date.now() - last.current.at < LIST_FRESH_MS;
    if (!asking && (fresh || pathname === "/")) return;
    const mine = ++newest.current;
    events.loadTonight(new Date()).then(
      (tonight) => {
        if (mine === newest.current) keep({ userId, tonight, at: Date.now() });
      },
      // Not knowing is not a reason to nag: the strip stays away, and the next page looks again.
      () => {
        if (mine === newest.current) keep(null);
      },
    );
  }, [events, userId, named, looking, pathname, asked, keep]);
  const now = new Date();
  const tonight = active && looking && seen?.userId === userId ? seen.tonight : null;
  const found = tonight && userId && notOnList(tonight, userId, now) ? { night: tonight.night, ask: listAsk(tonight, userId) } : null;
  return { night: found?.night ?? null, ask: found?.ask ?? "Count me in", recheck, share };
}

