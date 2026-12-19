import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";
import { loadEnv } from "vite";

// The tests see the same Supabase settings the build does: the environment first, then
// apps/web/.env.local and the other files Vite reads. sign-in.e2e.ts runs only when they are set.
const env = loadEnv("production", fileURLToPath(new URL("..", import.meta.url)), "VITE_");
for (const [name, value] of Object.entries(env)) process.env[name] ??= value;

// The meetup rooms' Worker (apps/room), for the social meetup that keeps finding games. It needs the
// local stack's service role key, which is no VITE_ setting: `supabase status -o env` prints it as
// SERVICE_ROLE_KEY, and the README says how it gets here as SUPABASE_SERVICE_ROLE_KEY. With it, the
// Worker is started beside the app and the build is pointed at it; without it that one test skips.
const ROOM_URL = "http://localhost:8787";
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const rooms = Boolean(process.env.VITE_SUPABASE_URL && process.env.VITE_SUPABASE_ANON_KEY && serviceRoleKey);
if (rooms) process.env.VITE_ROOM_URL = ROOM_URL;
else delete process.env.VITE_ROOM_URL;

// Browser tests run in CI but never block a merge.
// Tests run against the production build served by `vite preview`.
export default defineConfig({
  // Waits for the local Auth server to load the club's email templates. See the file.
  globalSetup: fileURLToPath(new URL("./global-setup.ts", import.meta.url)),
  testDir: ".",
  testMatch: "*.e2e.ts",
  outputDir: "../test-results",
  reporter: [["list"], ["html", { outputFolder: "../playwright-report", open: "never" }]],
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: "http://localhost:4173", trace: "on-first-retry" },
  projects: [
    // A full night with a waitlist needs the home screen to itself: the waitlist moves by
    // itself only before a night starts, and the other files keep a night up that is being played
    // or has just closed, which the home screen shows first. So it runs alone, before them, and they
    // wait for it (waitlist.e2e.ts says more). If it fails, they are not run: fix it first, or run
    // them on their own with --no-deps.
    { name: "a full night, alone", testMatch: "waitlist.e2e.ts", use: { ...devices["Desktop Chrome"] } },
    { name: "chromium", testIgnore: ["waitlist.e2e.ts", "ladder.e2e.ts"], use: { ...devices["Desktop Chrome"] }, dependencies: ["a full night, alone"] },
    // A Ladder night is open from early in the day, so while it is played it is the night the
    // home screen shows: it waits for every other file, whose nights are closed by then, and runs last.
    { name: "a ladder night, last", testMatch: "ladder.e2e.ts", use: { ...devices["Desktop Chrome"] }, dependencies: ["chromium"] },
  ],
  webServer: [
    // Signed out it answers 401, which is how Playwright knows it is up.
    ...(rooms
      ? [
          {
            command: `pnpm exec wrangler dev --port 8787 --var SUPABASE_URL:${process.env.VITE_SUPABASE_URL} --var SUPABASE_ANON_KEY:${process.env.VITE_SUPABASE_ANON_KEY} --var SUPABASE_SERVICE_ROLE_KEY:${serviceRoleKey}`,
            cwd: "../../room",
            url: `${ROOM_URL}/rooms/00000000-0000-4000-8000-000000000000`,
            reuseExistingServer: !process.env.CI,
          },
        ]
      : []),
    {
      command: "pnpm build && pnpm preview --port 4173 --strictPort",
      cwd: "..",
      url: "http://localhost:4173",
      reuseExistingServer: !process.env.CI,
    },
    // The demo, built beside it into dist-demo (README, "Demo mode"), for the screens that want made-up
    // people and no database: the wide layout. With no Supabase settings, whatever
    // .env.local says, since real settings always win over the flag. After the build above, which
    // writes src/tokens.css first. From Vite 8.4 a second `vite preview` of one project is refused
    // ("Found another Vite preview process for this project"), which is this one, beside the
    // preview above: --bypass-lock is the flag Vite's own message names for it.
    {
      command: "pnpm exec vite build --outDir dist-demo && pnpm exec vite preview --outDir dist-demo --port 4174 --strictPort --bypass-lock",
      cwd: "..",
      url: "http://localhost:4174",
      reuseExistingServer: !process.env.CI,
      env: { VITE_DEMO: "true", VITE_SUPABASE_URL: "", VITE_SUPABASE_ANON_KEY: "" },
    },
  ],
});
