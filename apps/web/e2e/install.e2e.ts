import { expect, test } from "@playwright/test";

// Putting the app on the home screen. What can be proved without a real phone: that
// Chromium finds the app installable as it is, with no service worker. The offer itself, to an
// iPhone's Safari as the browser describes itself, is a step of rehearsal.e2e.ts, which has a
// night taking check-ins. A real iPhone and a real Android phone are still to be tried by hand
// before merging.

test("Chromium finds the app installable: a manifest it can read, and no installability errors", async ({ page }) => {
  await page.goto("/");
  const cdp = await page.context().newCDPSession(page);
  const manifest = await cdp.send("Page.getAppManifest");
  expect(manifest.url).toMatch(/\/site\.webmanifest$/);
  expect(manifest.errors).toEqual([]);
  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  expect(installabilityErrors).toEqual([]);
  // Installable with no service worker: Chrome stopped asking for one (Chrome 108 on Android).
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
});
