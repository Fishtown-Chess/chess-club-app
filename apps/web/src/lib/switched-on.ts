// Three things a build can switch on by naming them: the bot check on sign-in, page
// views and the meetup rooms. Read here, from the build's own variables, by the pages that say what the app does: the
// privacy page names each only while it is on. The modules that do the work read lib/config.ts.

const named = (value: unknown) => typeof value === "string" && value.trim() !== "";

/** Whether this build has the bot check on sign-in (a Turnstile site key). */
export const botCheckOn = () => named(import.meta.env.VITE_TURNSTILE_SITE_KEY);

/** Whether this build counts page views (the club's GoatCounter address). The demo never does. */
export const pageViewsOn = () => import.meta.env.VITE_DEMO !== "true" && named(import.meta.env.VITE_GOATCOUNTER_URL);

/** Whether this build has the meetup rooms (the Worker's address): a social meetup can have a board count. The demo's rooms are in its own tab. */
export const roomsOn = () => import.meta.env.VITE_DEMO !== "true" && named(import.meta.env.VITE_ROOM_URL);

/** Whether a social meetup here can keep finding games: with the rooms, or in the demo, which has its own. */
export const findsGamesOn = () => import.meta.env.VITE_DEMO === "true" || named(import.meta.env.VITE_ROOM_URL);
