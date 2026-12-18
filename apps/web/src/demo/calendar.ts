// The demo's calendar feed and unsubscribe (see demo.ts): made-up secrets for each persona, a feed
// address on a host that answers nothing, and the unsubscribe page's button turning the persona's
// calendar emails off in the tab. Nothing leaves the browser. A sample email shows what the edge
// function would send, its "Stop calendar emails" link to this app's own /unsubscribe page.
import { nightIcs, signupEmail } from "@fscc/rules";
import { theClub } from "../club/club";
import { feedAddresses, UNSUBSCRIBE_PATH, type CalendarStore } from "../calendar/calendar";
import { icsHref } from "../events/calendar";
import { demoNight } from "./demo-night";
import { PEOPLE, personById } from "./personas";
import type { DemoStore } from "./store";
import type { DemoTonight } from "./tonight";

/** Where the demo's feed says it lives: a reserved name (RFC 2606), so no calendar can reach it. */
export const DEMO_SUPABASE_URL = "https://calendar.demo.invalid";

const hex = (userId: string) => userId.replace(/-/g, "");

/** A persona's link secret, as the database makes one: 64 hex digits, the same each visit. */
export function demoLinkToken(userId: string): string {
  return hex(userId).repeat(2);
}

/** A persona's first feed secret, until "Make a new address". */
function firstFeedToken(userId: string): string {
  return [...hex(userId)].reverse().join("") + hex(userId);
}

function randomToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function demoCalendar(store: DemoStore, tonight: Pick<DemoTonight, "tonightNow">): CalendarStore {
  const { pause, delayMs } = store;
  const viewer = () => {
    const id = store.viewerId();
    if (id === null) throw new Error("Nobody is signed in");
    return id;
  };
  const feedOf = (userId: string) => store.state.feedTokens[userId] ?? firstFeedToken(userId);
  return {
    async loadFeed() {
      await pause(delayMs / 2);
      return feedAddresses(DEMO_SUPABASE_URL, feedOf(viewer()));
    },
    async newFeed() {
      await pause(delayMs);
      const userId = viewer();
      const token = randomToken();
      store.change({ feedTokens: { ...store.state.feedTokens, [userId]: token } }, false);
      return feedAddresses(DEMO_SUPABASE_URL, token);
    },
    // As unsubscribe_calendar_emails(): whoever the secret is, signed in or not.
    async unsubscribe(linkToken) {
      await pause(delayMs);
      const person = Object.values(PEOPLE).find((one) => demoLinkToken(one.id) === linkToken);
      if (!person) return "bad-link";
      store.change({ profiles: { ...store.state.profiles, [person.id]: { ...store.profileOf(person), calendarEmails: false } } }, false);
      return "off";
    },
    // The confirmation of a space on the demo's night, as send-emails would build it.
    async sampleEmail(origin) {
      await pause(delayMs / 2);
      const userId = viewer();
      const person = personById(userId);
      const now = new Date();
      const club = theClub();
      const night = tonight.tonightNow(now)?.night ?? demoNight("before", now)!;
      return signupEmail({
        name: person ? store.profileOf(person).displayName : null,
        night,
        place: "in",
        links: {
          app: origin,
          unsubscribe: `${origin}${UNSUBSCRIBE_PATH}?token=${demoLinkToken(userId)}`,
          ics: icsHref(nightIcs(night, origin, now, club)),
        },
        club,
      });
    },
  };
}
