// The demo's profiles (see demo.ts): the personas' as they start, with whatever they saved on top.
import type { EventStore } from "../events/events";
import { NameTakenError, sameName, type ProfileStore } from "../profile/profile";
import { TERMS_VERSION, TermsChangedError } from "../terms/terms";
import { demoCard, demoCardGames } from "./card";
import { everyone } from "./people";
import { personById } from "./personas";
import { clubRatings, historyPage, ratingRecord } from "./ratings";
import type { DemoStore } from "./store";

/** `seasons`: the demo's own season tables (events.ts), so a card's seasons say what the Season page does. */
export function demoProfiles(store: DemoStore, seasons: Pick<EventStore, "loadSeason">): ProfileStore {
  const { pause, delayMs } = store;
  return {
    async load(userId) {
      await pause(delayMs / 2);
      const person = personById(userId);
      if (!person) throw new Error("No such demo player");
      return { ...store.profileOf(person), confirmed: store.confirmedOf(person) };
    },
    async save(userId, profile, agreedTo) {
      await pause(delayMs);
      const player = personById(userId);
      if (!player) throw new Error("No such demo player");
      // As the real store: no two members on one name.
      if (everyone(store).some((person) => person.userId !== userId && sameName(person.displayName, profile.displayName))) {
        throw new NameTakenError();
      }
      // As the database, an agreement is to the rules and terms as they are now. The form
      // always sends one with a first save, which the database requires; a first save here without
      // it goes through, and then the screen that asks again comes up, as it would for a player
      // from before there were any.
      if (agreedTo !== undefined && agreedTo !== TERMS_VERSION) throw new TermsChangedError();
      // The player's own save takes the place of a name an organizer gave them.
      const nameEdits = { ...store.state.nameEdits };
      delete nameEdits[userId];
      store.change(
        {
          // A save without the outside rating, once it is fixed, keeps the one there was.
          profiles: { ...store.state.profiles, [userId]: { ...store.profileOf(player), ...profile } },
          nameEdits,
          ...(agreedTo === undefined ? {} : { agreements: { ...store.state.agreements, [userId]: agreedTo } }),
        },
        false,
      );
    },
    async agree(userId, version) {
      await pause(delayMs);
      if (version !== TERMS_VERSION) throw new TermsChangedError();
      store.change({ agreements: { ...store.state.agreements, [userId]: version } }, false);
    },
    async loadRating(userId) {
      await pause(delayMs / 2);
      const now = new Date();
      return ratingRecord(store, userId, clubRatings(store, now), now);
    },
    // As the database keeps it: once, and the first answer stands.
    async saveHeard(userId, source) {
      await pause(delayMs / 2);
      if (store.state.heard[userId]) return;
      store.change({ heard: { ...store.state.heard, [userId]: source } }, false);
    },
    // Any player's card, as the database's reads give it to whoever is looking (card.ts).
    async loadCard(userId) {
      await pause(delayMs / 2);
      return demoCard(store, seasons, userId, new Date());
    },
    async loadCardGames(userId, offset) {
      await pause(delayMs / 2);
      return demoCardGames(store, userId, offset, new Date());
    },
    // As the database answers it: for whoever is signed in, and nobody else.
    async loadHistory(query) {
      await pause(delayMs / 2);
      const viewer = store.viewerId();
      if (viewer === null) throw new Error("Nobody is signed in");
      return historyPage(store, viewer, query, new Date());
    },
  };
}
