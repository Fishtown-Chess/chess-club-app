import { devices, expect, test } from "@playwright/test";
import { agreeToTheRulesAndTerms, expectSignedIn, header, onPath, signInByCode, signInByLink, signOut } from "./signing-in";

// The door code, against the local stack. The code holds the production site's front door,
// so here the front door of this build stands in for it: the same path, "/", and nothing else.
// Needs `supabase start` and the build made with its settings, like sign-in.e2e.ts.
test.skip(!process.env.VITE_SUPABASE_URL, "No Supabase settings: run `supabase start` and fill in apps/web/.env.local");

test.describe.configure({ mode: "parallel" });
test.use({ ...devices["Pixel 7"] });

/** The path the printed code opens (the address in the theme, which ends at the slash). */
const FRONT_DOOR = "/";

test("a new player scans the code, signs in, sets up, is told how the night works once, and lands home", async ({ page }) => {
  await page.goto(FRONT_DOOR);
  // The front door is the club's homepage for someone not signed in; the way in is in the header.
  await expect(page.getByRole("heading", { level: 1, name: "Rookwood Chess Club" })).toBeVisible();
  await header(page).getByRole("link", { name: "Sign in / Sign up" }).click();
  await onPath(page, "/sign-in");

  const address = `door.${Date.now().toString(36)}.${test.info().workerIndex}@example.com`;
  await signInByCode(page, address);
  await onPath(page, "/me");
  const name = `Door ${Date.now().toString(36)}`;
  await page.getByLabel("Name").fill(name);
  await agreeToTheRulesAndTerms(page);
  await page.getByRole("button", { name: "Save" }).click();

  await onPath(page, "/welcome");
  await expect(page.getByRole("heading", { level: 1, name: "How the meetup works" })).toBeVisible();
  await expect(page.getByRole("listitem")).toHaveCount(3);
  await page.screenshot({ path: test.info().outputPath("welcome.png") });
  // One tap, without scrolling, even on a small phone.
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(page.getByRole("button", { name: "Got it" })).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Got it" }).click();
  await onPath(page, "/");
  await expectSignedIn(page, name);
  await expect(page.getByRole("heading", { name: "How the meetup works" })).toHaveCount(0);

  // New here: the meetup's numbers and no names, and a screen about other
  // members says when it will be there. The database gives a new account nobody else's rows.
  const numbers = page.getByRole("group", { name: "Who's coming" });
  await expect(numbers).toContainText(/\d+ coming/);
  await expect(numbers).toContainText("Names show up once you've checked in to your first meetup.");
  await expect(numbers.getByRole("button")).toHaveCount(0);
  await page.goto("/roster");
  await expect(page.getByRole("heading", { level: 1, name: "After your first meetup" })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Meetup" }).click();
  await onPath(page, "/");

  // Never again: not on a reload, not after signing out and in, not by typing the address.
  await page.reload();
  await onPath(page, "/");
  await page.goto("/welcome");
  await onPath(page, "/");
  await signOut(page);
  await signInByCode(page, address);
  await onPath(page, "/");
  await expect(page.getByRole("heading", { name: "How the meetup works" })).toHaveCount(0);
});

test("a player already signed in scans the code and is on the home screen", async ({ page }) => {
  // A seeded player no other test signs in: a second sign-in email would spoil the first.
  await signInByLink(page, "mei.tanaka@example.com");
  // Signed in for sure, not just landed on the link's address, before the code is opened.
  await expectSignedIn(page, "Mei Tanaka");
  await page.goto(FRONT_DOOR);
  await onPath(page, "/");
  await expectSignedIn(page, "Mei Tanaka");
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("How the meetup works");
});

// The organizer's side, finding the code and printing it, is in rehearsal.e2e.ts: the seed has
// two organizers and the other test files sign them in at the same time as this one would.
