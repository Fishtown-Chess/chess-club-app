// "Delete my account" in the demo, by the same rules as the database: only a player asks, with
// their own name typed; not while suspended, and not while checked in to today's meetup; asking takes
// their places on meetups to come; a marked account sees one page until it is kept. The demo keeps
// nothing for 30 days, so no account ever goes: it is here so the screens can be looked at.
import { ACCOUNT_REMOVAL_DAYS, DeleteRefusedError, type AccountStore, type LeavingAccount } from "../account/account";
import { demoRoleOf } from "./people";
import { withoutRemoval, type DemoStore } from "./store";

const DAY = 86_400_000;

export function demoAccount(
  store: DemoStore,
  /** Who is checked in to today's meetup, while it is open. */
  checkedInNow: () => readonly string[],
  /** What asking takes from today's meetup (the demo's night): the sign-up or the waitlist place. */
  takeTonight: (userId: string, now: Date) => void = () => {},
): AccountStore {
  const { pause, delayMs, nameOf } = store;
  return {
    async askToDelete(name) {
      await pause(delayMs);
      const userId = store.viewerId();
      if (userId === null) throw new Error("Nobody is signed in");
      const already = store.state.removals[userId];
      if (already) return { removeAfter: already };
      if (name.trim() !== nameOf(userId)) throw new DeleteRefusedError("name");
      if (demoRoleOf(store, userId) !== "player") throw new DeleteRefusedError("staff");
      if (store.banOf(userId)) throw new DeleteRefusedError("suspended");
      if (store.state.closedResults === null && checkedInNow().includes(userId)) throw new DeleteRefusedError("in-meetup");
      const now = new Date();
      const removeAfter = new Date(now.getTime() + ACCOUNT_REMOVAL_DAYS * DAY).toISOString();
      const { seasonSignUps, nextNightIn, removals } = store.state;
      store.change(
        {
          removals: { ...removals, [userId]: removeAfter },
          // Their plans go: the seasons they signed up for, and the next meetup they counted in for.
          seasonSignUps: Object.fromEntries(Object.entries(seasonSignUps).map(([season, ids]) => [season, (ids ?? []).filter((id) => id !== userId)])),
          nextNightIn: nextNightIn.filter((id) => id !== userId),
        },
        // The session says the account is marked. The real function also ends it; here the screen's own sign-out does.
        true,
      );
      takeTonight(userId, now);
      store.nightChanged();
      return { removeAfter };
    },
    async keep() {
      await pause(delayMs);
      const userId = store.viewerId();
      if (userId === null) throw new Error("Nobody is signed in");
      store.change({ removals: withoutRemoval(store.state.removals, userId) }, true);
    },
    async loadLeaving() {
      await pause(delayMs / 2);
      // As row-level security answers: an admin reads every row, anyone else none of the others'.
      if (!store.viewerIsAdmin()) return [];
      return Object.entries(store.state.removals)
        .flatMap(([userId, removeAfter]): LeavingAccount[] =>
          removeAfter === undefined ? [] : [{ userId, displayName: nameOf(userId), removeAfter, heldUp: null }],
        )
        .sort((a, b) => a.removeAfter.localeCompare(b.removeAfter));
    },
  };
}
