// Two things a build can switch on by naming them: the bot check on sign-in and page
// views. Read here, from the build's own variables, by the pages that say what the app does: the
// privacy page names each only while it is on. The modules that do the work read lib/config.ts.

const named = (value: unknown) => typeof value === "string" && value.trim() !== "";

/** Whether this build has the bot check on sign-in (a Turnstile site key). */
export const botCheckOn = () => named(import.meta.env.VITE_TURNSTILE_SITE_KEY);

/** Whether this build counts page views (the club's GoatCounter address). The demo never does. */
export const pageViewsOn = () => import.meta.env.VITE_DEMO !== "true" && named(import.meta.env.VITE_GOATCOUNTER_URL);
