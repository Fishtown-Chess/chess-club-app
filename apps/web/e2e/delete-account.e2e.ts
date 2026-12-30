import { devices, expect, test } from "@playwright/test";
import { agreeToTheRulesAndTerms, expectNowhereToGo, expectSignedIn, goToProfile, onPath, signInByCode } from "./signing-in";

// "Delete my account", against the local stack: a new player asks from the foot of their profile,
// is signed out on the goodbye page, signs in again to one page with the date, and keeps the account.
// The account is this test's own, so it needs no reset database. The removal itself, 30 days on, is
// the database's (pgTAP 95). Needs `supabase start` and the build made with its settings, like sign-in.e2e.ts.
test.skip(!process.env.VITE_SUPABASE_URL, "No Supabase settings: run `supabase start` and fill in apps/web/.env.local");

test.use({ ...devices["Pixel 7"] });

test("a player deletes their own account, is signed out, and keeps it when they sign in again", async ({ page }) => {
  const stamp = `${Date.now().toString(36)}${test.info().workerIndex}`;
  const address = `leaving.${stamp}@example.com`;
  const name = `Leaving ${stamp}`;
  await signInByCode(page, address);
  await onPath(page, "/me");
  await page.getByLabel("Name").fill(name);
  await agreeToTheRulesAndTerms(page);
  await page.getByRole("button", { name: "Save" }).click();
  await onPath(page, "/welcome");
  await page.getByRole("button", { name: "Got it" }).click();
  await onPath(page, "/");
  await expectSignedIn(page, name);

  // The button is the last thing on the profile, and asks first.
  await goToProfile(page);
  const button = page.getByRole("button", { name: "Delete my account" });
  await button.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("profile-foot.png") });
  await button.click();
  const sheet = page.getByRole("alertdialog", { name: "Delete your account?" });
  await expect(sheet.getByRole("list", { name: "What goes" })).toBeVisible();
  await expect(sheet.getByRole("list", { name: "What stays" })).toBeVisible();
  const goAhead = sheet.getByRole("button", { name: "Delete my account" });
  await expect(goAhead).toBeDisabled();
  await sheet.getByLabel("Type your name to confirm").fill(name);
  await page.screenshot({ path: test.info().outputPath("sheet.png") });
  await goAhead.click();

  // Signed out, on a page that says when it goes and how to keep it.
  await onPath(page, "/goodbye");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Your account will be deleted on \d{1,2} [A-Z][a-z]+( \d{4})?$/);
  await expect(page.getByText("signing in again with the same email or Google account makes a new, empty account")).toBeVisible();
  await expect(page.getByRole("banner").getByRole("link", { name: "Sign in / Sign up" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("goodbye.png") });
  // The session is gone, not only hidden: a page of the app sends them to sign in.
  await page.goto("/season");
  await onPath(page, "/sign-in");

  // Signing in again within the 30 days: one page, wherever they were going.
  await signInByCode(page, address);
  await onPath(page, "/season");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Your account will be deleted on /);
  await expectNowhereToGo(page);
  await page.screenshot({ path: test.info().outputPath("leaving.png") });
  await page.goto("/me");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Your account will be deleted on /);

  // Keeping it brings the app back.
  await page.getByRole("button", { name: "Keep my account" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete my account" })).toBeVisible();
});
