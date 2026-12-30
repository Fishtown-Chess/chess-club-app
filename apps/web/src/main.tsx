import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./App";
import { noBackendSource } from "./auth/auth";
import { readReturnError } from "./auth/return-error";
import { supabaseSessionSource, supabaseSignIn } from "./auth/supabase-auth";
import { supabaseBans } from "./bans/supabase-bans";
import { supabaseCalendar } from "./calendar/supabase-calendar";
import { setClub, startClub, UNNAMED_CLUB } from "./club/club";
import { supabaseClub } from "./club/supabase-club";
import { supabaseLeagues } from "./leagues/supabase-leagues";
import { supabaseCameBack } from "./came-back/supabase-came-back";
import type { Backend } from "./backend";
import { blogOfThisBuild } from "./blog/posts-in-files";
import { supabaseEvents } from "./events/supabase-events";
import { roomClient } from "./events/room";
import { supabaseFeedback } from "./feedback/supabase-feedback";
import { supabaseFunctions } from "./functions/supabase-functions";
import { watchInstallPrompt } from "./install/install";
import { supabaseOrganize } from "./organize/supabase-organize";
import { supabasePeople } from "./people/supabase-people";
import { supabaseRoster } from "./roster/supabase-roster";
import { supabaseTrophies } from "./trophies/supabase-trophies";
import { supabaseProfiles } from "./profile/supabase-profile";
import { startPageViews } from "./lib/page-views";
import { SettingUp } from "./lib/Waiting";
import { readConfig } from "./lib/config";
import { reloadOnStaleBuild } from "./lib/stale-build";
import { getSupabase } from "./lib/supabase";
import { CLUB_WORDING } from "./wording/club";
import { setWording } from "./wording/wording";
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./tokens.css";
import "./styles.css";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const START_FAILED = "The club's app didn't start. Check your connection and reload.";

// The club's words where it wrote its own, and the core's for the rest: settled when the app is built.
setWording(CLUB_WORDING);

// First, before the Supabase client or the router can change the address.
const returnError = readReturnError(window.location);

// Chrome can offer to install the app as soon as the page loads, long before the home screen asks.
// Keep its offer for then, and keep its own bar off the screen at the door.
watchInstallPrompt(window);

// A tab from before the last deploy asks for a lazy screen's old file: reload into the new build.
reloadOnStaleBuild(window);

// Only a build made with VITE_DEMO=true contains the demo at all: this line is settled when the
// app is built, and without the flag the import below is left out of the bundle.
const loadDemo =
  import.meta.env.VITE_DEMO === "true"
    ? async () => ({ ...(await import("./demo/demo")), ...(await import("./demo/DemoBar")), ...(await import("./demo/club")) })
    : null;

/** Where the club's details are kept between visits, or nowhere when the browser closes storage to the page. */
function keptBetweenVisits(): Pick<Storage, "getItem" | "setItem"> {
  try {
    return window.localStorage;
  } catch {
    return { getItem: () => null, setItem: () => undefined };
  }
}

async function connect(): Promise<{ backend: Backend; DemoBar: typeof import("./demo/DemoBar").DemoBar | null }> {
  let config;
  try {
    config = readConfig(import.meta.env);
  } catch (error) {
    // No Supabase settings: a demo build is a demo. Real settings always win, so it never gets here with them.
    if (loadDemo) {
      const { demoBackend, DemoBar, demoClub } = await loadDemo();
      // The demo's club, before the demo makes its nights: their days are on the club's clock.
      setClub(await demoClub.load());
      return { backend: demoBackend(window.sessionStorage), DemoBar };
    }
    // A build with no Supabase settings still loads, signed out, and says sign-in opens soon.
    // That is the deployed site until it has a project to talk to.
    console.warn(error instanceof Error ? error.message : error);
    // With no database to ask, the club has no name yet.
    setClub(UNNAMED_CLUB);
    return {
      backend: {
        source: noBackendSource,
        signIn: null,
        profiles: null,
        events: null,
        functions: null,
        organize: null,
        people: null,
        feedback: null,
        cameBack: null,
        bans: null,
        calendar: null,
        leagues: null,
        roster: null,
        trophies: null,
        demo: null,
      },
      DemoBar: null,
    };
  }
  const client = getSupabase();
  // Page views: only in the real app, and only with the club's GoatCounter address set.
  startPageViews(config.goatCounterUrl);
  // Made at once, before anything is waited for: the session source listens to the Auth client
  // from the moment it starts, for a stored session that ends before the app is on screen.
  // The meetup rooms' Worker, when the club runs one: called with the member's own sign-in.
  const rooms = config.roomUrl ? roomClient(config.roomUrl, async () => (await client.auth.getSession()).data.session?.access_token ?? null) : null;
  const backend: Backend = {
    source: supabaseSessionSource(client),
    signIn: supabaseSignIn(client, config, window.location.origin),
    profiles: supabaseProfiles(client),
    events: supabaseEvents(client, rooms),
    functions: supabaseFunctions(client),
    organize: supabaseOrganize(client, rooms),
    people: supabasePeople(client),
    feedback: supabaseFeedback(client),
    cameBack: supabaseCameBack(client),
    bans: supabaseBans(client),
    calendar: supabaseCalendar(client, config.supabaseUrl),
    leagues: supabaseLeagues(client),
    roster: supabaseRoster(client),
    trophies: supabaseTrophies(client),
    demo: null,
  };
  // Who the club is, before anything is drawn: at once from the last visit, or from the database
  // on a first one, which is the only time the page waits for it.
  await startClub(supabaseClub(client), keptBetweenVisits());
  return { backend, DemoBar: null };
}

const container = document.getElementById("root");
if (!container) {
  throw new Error("Missing #root element in index.html");
}
const root = createRoot(container);

// Only a first visit waits long enough to see this: the loading line, which stays empty for a
// moment so a quick answer never flashes it. Without the club's name the page has no header yet.
root.render(
  <StrictMode>
    <main className="shell">
      <SettingUp />
    </main>
  </StrictMode>,
);

connect().then(
  ({ backend: { demo, ...backend }, DemoBar }) => {
    root.render(
      <StrictMode>
        <BrowserRouter>
          {/* The blog reads the build's own files, whatever the backend is. */}
          <App {...backend} blog={blogOfThisBuild} returnError={returnError} />
        </BrowserRouter>
        {demo && DemoBar && <DemoBar demo={demo} />}
      </StrictMode>,
    );
  },
  (error: unknown) => {
    // The app could not start (the demo failed to load, or the Supabase client would not set up).
    // Say so in the page's own words rather than leave it blank.
    console.error("Could not start the app", error);
    root.render(
      <StrictMode>
        <main className="shell">
          <p className="problem" role="alert">
            {START_FAILED}
          </p>
        </main>
      </StrictMode>,
    );
  },
);
