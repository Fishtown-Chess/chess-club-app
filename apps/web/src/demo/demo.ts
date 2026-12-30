// A stand-in backend for PR previews (see backend.ts). Everything here is made up and kept in
// the browser tab: no request leaves the page, no email is sent, and closing the tab forgets it.
// It exists so the sign-in and profile screens can be looked at, on a phone, before there is a
// Supabase project to sign in to, and afterwards without touching real players' data.
//
// The pieces: store.ts keeps the state and saves it; personas.ts are the people it can be looked
// at as; ratings.ts replays the club ratings; tonight.ts and pairing.ts are the night; and one file
// for each fake service: auth, profiles, events, functions, organize, people, feedback, the
// came-back board, bans, the calendar feed and the player's own account.
// controls.ts is what the demo bar does.
import type { Backend } from "../backend";
import { demoAccount } from "./account";
import { demoAuth } from "./auth";
import { demoBans } from "./bans";
import { demoCalendar } from "./calendar";
import { demoCameBack } from "./came-back";
import { demoControls, type DemoControls } from "./controls";
import { demoEvents } from "./events";
import { demoFeedback } from "./feedback";
import { demoLeagues } from "./leagues";
import { showStepsInDemo } from "../install/install";
import { demoFunctions } from "./functions";
import { demoLadder } from "./ladder";
import { clubRatings, ratingOf } from "./ratings";
import { demoOrganize } from "./organize";
import { demoPairing } from "./pairing";
import { demoPeopleStore, demoRoleOf } from "./people";
import { demoRoster } from "./roster";
import { demoProfiles } from "./profiles";
import { demoStore, type DemoStorage } from "./store";
import { demoTonight } from "./tonight";

export type { DemoControls, DemoOpponent, DemoState, OpponentMove } from "./controls";
export type { DemoPerson } from "./personas";

export function demoBackend(storage: DemoStorage, delayMs = 400): Backend & { demo: DemoControls } {
  const store = demoStore(storage, delayMs);
  const tonight = demoTonight(store);
  const pairing = demoPairing(store, tonight);
  // Tonight as a Ladder night, once the demo bar makes it one.
  const ladder = demoLadder(store, tonight.checkedInIds, () => {
    const ratings = clubRatings(store, new Date());
    return (id) => ratingOf(ratings, id);
  });
  tonight.useLadder(ladder);
  const { source, signIn, signInByEmail } = demoAuth(store);
  const demo = demoControls(store, tonight, pairing, signInByEmail, ladder);
  // The offer to put the app on the home screen shows its iPhone steps in any browser.
  showStepsInDemo();
  const events = demoEvents(store, tonight, ladder, pairing);
  return {
    source,
    signIn,
    profiles: demoProfiles(store, events),
    events,
    functions: demoFunctions(store, pairing, ladder),
    organize: demoOrganize(store, tonight, (night) => demo.setNight(night), pairing),
    people: demoPeopleStore(store),
    feedback: demoFeedback(store, tonight, storage),
    cameBack: demoCameBack(store, tonight),
    bans: demoBans(store, (userId) => demoRoleOf(store, userId), tonight.banned),
    calendar: demoCalendar(store, tonight),
    leagues: demoLeagues(store, tonight, events),
    roster: demoRoster(store),
    account: demoAccount(store, tonight.checkedInIds, tonight.banned),
    demo,
  };
}
