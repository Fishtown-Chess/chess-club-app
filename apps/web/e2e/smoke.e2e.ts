import { expect, test } from "@playwright/test";

test("the app loads and shows a heading", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");

  // Nobody is signed in, so "/" is the club's homepage, and the title is the club's name once.
  await expect(page.getByRole("heading", { level: 1, name: "Rookwood Chess Club" })).toBeVisible();
  await expect(page).toHaveTitle("Rookwood Chess Club");
  // Its next meetups come from the one read a visitor may make, or it says none is up.
  await expect(page.getByRole("region", { name: "Next meetups" }).getByText(/coming|Nobody yet|No meetup is up yet/).first()).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Sign in / Sign up" })).toBeVisible();
  // Arriving is not following a link: nothing has taken the focus.
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("BODY");
  expect(errors).toEqual([]);
});

// On a wide screen the page's column starts under the clock, as the header's own left edge does,
// rather than left of centre in a narrower box; on a phone both are 24px from the edge.
test("the page's column lines up with the clock in the header, wide and narrow", async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/sign-in");
    await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
    const brand = await page.locator(".brand").boundingBox();
    const column = await page.locator("main > section").first().boundingBox();
    expect(column?.x, `at ${width}px`).toBe(brand?.x);
    if (width === 390) expect(column?.x).toBe(24);
  }
});
