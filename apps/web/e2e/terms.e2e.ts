import { devices, expect, test } from "@playwright/test";
import { AGREE_FIRST, agreement, expectCurrentPage, expectNowhereToGo, expectSignedIn, header, onPath, signInByCode, signOut } from "./signing-in";

// How we play and the terms of use, against the local stack. A new player's tick is in
// sign-in.e2e.ts, door.e2e.ts and the rehearsal; this file is the pages themselves, and the screen
// that asks a player from before them to agree. Needs `supabase start` and the build made with its
// settings, like sign-in.e2e.ts.
test.skip(!process.env.VITE_SUPABASE_URL, "No Supabase settings: run `supabase start` and fill in apps/web/.env.local");

test.use({ ...devices["Pixel 7"] });

test("anyone can read how we play and the terms of use, and a link to one rule brings it into view", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Terms of use" }).click();
  await onPath(page, "/terms");
  await expect(page.getByRole("heading", { level: 1, name: "Terms of use" })).toBeVisible();
  // The page opens with the club's own line about itself, its first words in bold, whatever they are.
  await expect(page.locator("h1 + p[id] > strong")).toBeVisible();
  // Signed out, the header has the way in and nothing else, but for the blog of a club that has one.
  await expect(header(page).getByRole("link").filter({ hasNotText: "Blog" })).toHaveText(["Sign in / Sign up"]);

  // As the ban screen will link to it: the page is drawn after it arrives, and still goes there.
  await page.goto("/rules#no-outside-help");
  await expect(page.getByRole("heading", { level: 1, name: "How we play" })).toBeVisible();
  await expect(page.locator("#no-outside-help")).toBeInViewport();
  await expect(page.getByRole("heading", { level: 1 })).not.toBeInViewport();
});

// Ben Castellano is the seed's player from before there were rules and terms (supabase/seed.sql).
// He agrees here, so this test wants a reset database, as the rehearsal does.
test("a player from before the rules and terms is asked once, before anything else, and then plays", async ({ page }) => {
  const address = "ben.castellano@example.com";
  await page.goto("/season");
  await onPath(page, "/sign-in");
  await signInByCode(page, address);
  await onPath(page, "/season");
  const asking = page.getByRole("heading", { level: 1, name: "Before your next game" });
  await expect(asking, "Ben Castellano has agreed already: run `supabase db reset` and try again").toBeVisible();
  // The one thing to do on the screen: no header links or menu, the tick, and the button, without scrolling.
  await expectNowhereToGo(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  for (const size of [
    { width: 390, height: 844 },
    { width: 320, height: 568 },
  ]) {
    await page.setViewportSize(size);
    await expect(page.getByRole("button", { name: "Carry on" })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: test.info().outputPath(`asked-${size.width}.png`) });
  }

  // Not without the tick.
  await page.getByRole("button", { name: "Carry on" }).click();
  await expect(page.getByRole("alert")).toHaveText(AGREE_FIRST);
  await expect(agreement(page)).toBeFocused();

  // The pages stay open to him; the screen is there again when he comes back.
  await page.getByRole("link", { name: "How we play" }).click();
  await onPath(page, "/rules");
  await expect(page.getByRole("heading", { level: 1, name: "How we play" })).toBeVisible();
  await page.goBack();
  await expect(asking).toBeVisible();

  // The two links in the tick open a new tab, and leave this one as it is.
  const inTheTick = page.locator("label.agree").getByRole("link", { name: "terms of use", exact: true });
  const [opened] = await Promise.all([page.waitForEvent("popup"), inTheTick.click()]);
  await expect(opened.getByRole("heading", { level: 1, name: "Terms of use" })).toBeVisible();
  await opened.close();
  await expect(asking).toBeVisible();

  await agreement(page).check();
  await page.getByRole("button", { name: "Carry on" }).click();
  // The page he opened comes back, with the header.
  await expectCurrentPage(page, "Season");
  await expect(asking).toHaveCount(0);
  await onPath(page, "/season");
  await expectSignedIn(page, "Ben Castellano");

  // Once: not on a reload, not on another page, not after signing out and in.
  await page.reload();
  await expectCurrentPage(page, "Season");
  await expect(asking).toHaveCount(0);
  await page.goto("/me");
  // The profile is headed with the player's name.
  await expect(page.getByRole("heading", { level: 1, name: "Ben Castellano" })).toBeVisible();
  await signOut(page);
  await onPath(page, "/sign-in");
  await signInByCode(page, address);
  await onPath(page, "/");
  await expectSignedIn(page, "Ben Castellano");
  await expect(asking).toHaveCount(0);
});

test("a new player cannot get past the profile screen without the tick", async ({ page }) => {
  const address = `terms.${Date.now().toString(36)}.${test.info().workerIndex}@example.com`;
  await signInByCode(page, address);
  await onPath(page, "/me");
  await page.getByLabel("Name").fill(`Terms ${Date.now().toString(36)}`);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toHaveText(AGREE_FIRST);
  // Nothing was saved: the page they were going to is still out of reach.
  await page.goto("/season");
  await onPath(page, "/me");
  await expect(page.getByRole("heading", { level: 1, name: "What should we call you?" })).toBeVisible();
  for (const size of [
    { width: 390, height: 844 },
    { width: 320, height: 568 },
  ]) {
    await page.setViewportSize(size);
    await agreement(page).scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath(`first-visit-${size.width}.png`), fullPage: true });
  }
});
