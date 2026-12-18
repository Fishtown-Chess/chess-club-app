// The demo's roster: everyone the demo has made up who has saved a name, with
// the club rating the demo has worked out for them, as the database's two reads give it.
import { onRoster, type RosterMember, type RosterStore } from "../roster/roster";
import { everyone } from "./people";
import { clubRatings, ratingOf } from "./ratings";
import type { DemoStore } from "./store";

export function demoRoster(store: DemoStore): RosterStore {
  const { pause, delayMs } = store;
  return {
    async loadRoster() {
      await pause(delayMs / 2);
      const ratings = clubRatings(store, new Date());
      return everyone(store).map(
        (person): RosterMember => ({ ...person, ...onRoster(ratingOf(ratings, person.userId), store.ratingHiddenOf(person.userId)) }),
      );
    },
  };
}
