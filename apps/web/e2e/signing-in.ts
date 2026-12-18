import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { newestEmailId, nextEmail, signInCode, signInLink, type Email } from "./mailbox";

// Signing in by email on the sign-in screen, for every test that needs a real session.

/** The sign-in email's subject, with the code in it. */
export const SUBJECT = /^Your sign-in code is \d{6}$/;

// Playwright runs test files side by side, each in a worker process of its own, and two files sign
// the seeded admin in. A new sign-in email's code replaces the last one's, and Auth refuses a second
// email to an address within a second, so a worker asking while another was typing its code spoiled
// that code (the ban's browser test met it). So signing in holds the address against the others
// from asking for the email until its code or link is used; and the time of the last ask is kept
// beside the hold, so the next asks a second later whichever worker it is.
const HOLDS = join(tmpdir(), "fscc-e2e-sign-in");
// A hold older than this was left by a worker that stopped mid-way.
const LEFT_BEHIND = 120_000;

// Auth sends one email per address per second (`max_frequency` in supabase/config.toml) and
// refuses the next as "a lot of emails". Asking twice for the same address waits out that second.
const ONE_EMAIL_PER = 1_100;

/** When `address` was last asked for an email, by any worker: the moment the screen said so. */
function lastAsked(address: string): number {
  try {
    return Number(readFileSync(join(HOLDS, `${address}.asked`), "utf8")) || 0;
  } catch {
    return 0;
  }
}

/** Runs `signIn` while holding `address` against every other worker's sign-in to it. */
async function holding<T>(address: string, signIn: () => Promise<T>): Promise<T> {
  mkdirSync(HOLDS, { recursive: true });
  const hold = join(HOLDS, `${address}.held`);
  for (;;) {
    try {
      mkdirSync(hold);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      try {
        if (Date.now() - statSync(hold).mtimeMs > LEFT_BEHIND) rmSync(hold, { recursive: true, force: true });
      } catch {
        // Let go of meanwhile.
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  try {
    return await signIn();
  } finally {
    rmSync(hold, { recursive: true, force: true });
  }
}

/**
 * Asks for a sign-in email on the sign-in screen and returns it from the inbox. An address another
 * test file signs in to as well is signed in with signInByLink or signInByCode, which hold it.
 */
export async function askForEmail(page: Page, address: string): Promise<Email> {
  const wait = lastAsked(address) + ONE_EMAIL_PER - Date.now();
  if (wait > 0) await page.waitForTimeout(wait);
  const before = await newestEmailId(page.request, address);
  const since = new Date();
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(address);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  mkdirSync(HOLDS, { recursive: true });
  writeFileSync(join(HOLDS, `${address}.asked`), String(Date.now()));
  const email = await nextEmail(page.request, address, since, before);
  expect(email.subject).toMatch(SUBJECT);
  return email;
}

/** The whole way in by the email's link. Returns the link. */
export async function signInByLink(page: Page, address: string): Promise<string> {
  return await holding(address, async () => {
    const link = signInLink(await askForEmail(page, address));
    await page.goto(link);
    return link;
  });
}

/** The whole way in by typing the email's code on the "Check your email" screen. */
export async function signInByCode(page: Page, address: string): Promise<void> {
  await holding(address, async () => {
    const code = signInCode(await askForEmail(page, address));
    await page.getByLabel("Code from the email").fill(code);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    // Held until the code is used: the screen leaves "Check your email" once it has signed in.
    await expect(page.getByRole("heading", { name: "Check your email" }), "the code signs in").toBeHidden({
      timeout: 20_000,
    });
  });
}

/**
 * The one tick that agrees to the rules and terms, on a first save and when asked again. The age in
 * it is the club's own, so these tests read the same with a club's wording as with the core's.
 */
export const agreement = (page: Page) =>
  page.getByRole("checkbox", { name: /^I'm \d+ or older, and I agree to the rules of engagement and terms of use$/ });

/** Under the box when it is left empty. */
export const AGREE_FIRST = /^Tick the box to say you're \d+ or older and you agree\.$/;

/** Ticks it, as a new player does on their first save of the profile, before Save. */
export async function agreeToTheRulesAndTerms(page: Page): Promise<void> {
  await agreement(page).check();
}

/**
 * The main navigation. On a laptop it is the sidebar's links: Meetup, Season, Roster
 * and Past nights, Organize and People and roles as the role allows, and the player's initials. On a
 * phone they are not there: the destinations are in the menu, and this finds
 * them once it is open (see openMenu). Signed out, at any width, it is the "Sign in / Sign up" link.
 */
export const header = (page: Page) => page.getByRole("navigation", { name: "Main" });

/** The menu's button, which a phone's header has in place of the links: three lines, named "Menu". */
export const menuButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: /^Menu/ });

/** Opens the menu on a phone, and gives back its sheet. */
export async function openMenu(page: Page): Promise<Locator> {
  await menuButton(page).click();
  const sheet = page.getByRole("dialog", { name: "Menu" });
  await expect(sheet).toBeVisible();
  return sheet;
}

/**
 * Signed in, with somewhere to go, as the header shows it at either width: on a laptop the
 * player's name on their circle, on a phone the menu's button.
 */
export async function expectSignedIn(page: Page, name: string, options?: { timeout?: number }): Promise<void> {
  await expect(header(page).getByRole("link", { name }).or(menuButton(page))).toBeVisible(options);
}

/**
 * Goes to one of the header's destinations as the person would at this width: the link in a
 * laptop's sidebar, or the row of the phone's menu. `row` is the menu's name for it, should the
 * two ever differ; none does now.
 */
export async function goTo(page: Page, name: string, row = name): Promise<void> {
  const link = header(page).getByRole("link", { name, exact: true });
  await expect(link.or(menuButton(page))).toBeVisible();
  if (await menuButton(page).isVisible()) {
    const sheet = await openMenu(page);
    await sheet.getByRole("link", { name: new RegExp(`^${row}`) }).click();
    await expect(sheet).toHaveCount(0);
  } else {
    await link.click();
  }
}

/** Whether the header offers this person a destination: a link in a laptop's row, or a row of the phone's menu. */
export async function expectDestination(page: Page, name: string, offered = true): Promise<void> {
  // Whichever form of the header this width has, once the person is signed in and it is drawn.
  await expect(header(page).or(menuButton(page))).toBeVisible();
  if (await menuButton(page).isVisible()) {
    const sheet = await openMenu(page);
    await expect(sheet.getByRole("link", { name: new RegExp(`^${name}`) })).toHaveCount(offered ? 1 : 0);
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toHaveCount(0);
  } else {
    await expect(header(page).getByRole("link", { name, exact: true })).toHaveCount(offered ? 1 : 0);
  }
}

/** The header's mark on the page the person is on: a laptop's link, or the row of a phone's menu. */
export async function expectCurrentPage(page: Page, name: string): Promise<void> {
  const link = header(page).getByRole("link", { name, exact: true });
  await expect(link.or(menuButton(page))).toBeVisible();
  if (await menuButton(page).isVisible()) {
    const sheet = await openMenu(page);
    await expect(sheet.getByRole("link", { name: new RegExp(`^${name}`) })).toHaveAttribute("aria-current", "page");
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toHaveCount(0);
  } else {
    await expect(link).toHaveAttribute("aria-current", "page");
  }
}

/** The tray a phone's Meetup opens from its "Who's coming" row. */
const whosComingTray = (page: Page) => page.getByRole("dialog", { name: "Who's coming" });

/**
 * Who is here, coming or waiting, on Meetup, as the person finds it at this width.
 * A laptop has the lists open in a panel beside the night. A phone has one row, which opens a tray
 * with a part for each list: this opens it, picks the part, and gives back the list. On a phone,
 * call closeWhosComing() before tapping anything on the page under the tray.
 */
export async function whosComing(page: Page, list: "Here" | "Coming" | "Waiting"): Promise<Locator> {
  const row = page.getByRole("button", { name: /^Who's coming/ });
  const panel = page.getByRole("complementary", { name: "Who's coming" });
  // Whichever form this width has, once Meetup is drawn.
  await expect(row.or(panel).or(whosComingTray(page)).first()).toBeVisible();
  if (await panel.isVisible()) return panel.getByRole("region", { name: list });
  const tray = whosComingTray(page);
  if (!(await tray.isVisible())) await row.click();
  await expect(tray).toBeVisible();
  // With one list the tray has no parts to choose between.
  const part = tray.getByRole("tab", { name: new RegExp(`^${list}`) });
  if ((await part.count()) > 0) await part.click();
  return tray.getByRole("region", { name: list });
}

/** Puts the tray away, on a phone, with the button at its top. Does nothing on a laptop. */
export async function closeWhosComing(page: Page): Promise<void> {
  const tray = whosComingTray(page);
  if (!(await tray.isVisible())) return;
  await tray.getByRole("button", { name: "Close" }).click();
  await expect(tray).toHaveCount(0);
}

/** A header with nowhere to go: no links and no menu, as a new account's is, and a suspended player's. */
export async function expectNowhereToGo(page: Page): Promise<void> {
  await expect(header(page)).toHaveCount(0);
  await expect(menuButton(page)).toHaveCount(0);
}

/** The red dot in the header: on Meetup in a laptop's row, on the menu's button on a phone. */
export const headerDot = (page: Page) => page.getByRole("banner").getByRole("img", { name: "Action needed" });

/** Opens the player's own profile: their circle on a laptop, the first row of the menu on a phone. */
export async function goToProfile(page: Page): Promise<void> {
  const circle = header(page).locator('a[href="/me"]');
  await expect(circle.or(menuButton(page))).toBeVisible();
  if (await menuButton(page).isVisible()) await (await openMenu(page)).locator('a[href="/me"]').click();
  else await circle.click();
  await onPath(page, "/me");
}

/**
 * The header at every width: one row, at most 60px tall, and no page that scrolls
 * sideways. At 390px and at 320px it is the clock, which is a 48px target (rule 6), and for someone
 * signed in with somewhere to go, the menu's button: 48px square, on the same line, inside the
 * edge, with the row of links not there. At 1280px, signed in with somewhere to go, the header is
 * a sidebar down the left of the window: 216px wide, each link a 48px target, one
 * under another and inside it, the player's initials a 40px circle, and the button is gone. Signed
 * out it is still one row at that width. The test notes the height at each width, which the HTML
 * report shows.
 */
export async function expectOneRowHeader(page: Page): Promise<void> {
  const before = page.viewportSize();
  const banner = page.getByRole("banner");
  // The row of links is in the page at every width, shown or not, for whoever has somewhere to go.
  const row = banner.locator(".nav-row");
  const hasSomewhereToGo = (await row.count()) > 0;
  for (const width of [390, 320, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const phone = width < 900;
    // A laptop's header is a sidebar for someone with somewhere to go.
    const sidebar = hasSomewhereToGo && !phone;
    const box = await banner.boundingBox();
    test.info().annotations.push({ type: "header", description: `${box?.height}px tall at ${width}px wide` });
    if (sidebar) expect(box?.width, `the sidebar's width at ${width}px`).toBe(216);
    else expect(box?.height, `the header's height at ${width}px`).toBeLessThanOrEqual(60);
    const links = await banner.getByRole("link").evaluateAll((elements) =>
      elements.map((element) => {
        const { top, height, right } = element.getBoundingClientRect();
        return { top: Math.round(top), height, right };
      }),
    );
    // One row across the top; in the sidebar, one link under another.
    const lines = new Set(links.map((link) => link.top)).size;
    if (sidebar) expect(lines, `links one under another at ${width}px`).toBe(links.length);
    else expect(lines, `rows of links at ${width}px`).toBe(1);
    for (const link of links) {
      // The clock and the club's name at the sidebar's top are as tall as the name's two lines.
      expect(link.height, `a link's height at ${width}px`).toBeGreaterThanOrEqual(sidebar ? 44 : 48);
      expect(link.right, `a link's right edge at ${width}px`).toBeLessThanOrEqual(sidebar ? 216 : width);
    }
    if (hasSomewhereToGo && phone) {
      await expect(row, `the row of links at ${width}px`).toBeHidden();
      const button = await menuButton(page).boundingBox();
      expect(button, `the menu's button at ${width}px`).toMatchObject({ width: 48, height: 48 });
      expect(Math.round(button!.y), `the menu's button's line at ${width}px`).toBe(links[0]!.top);
      expect(button!.x + button!.width, `the menu's button's right edge at ${width}px`).toBeLessThanOrEqual(width);
    } else {
      await expect(menuButton(page), `the menu's button at ${width}px`).toBeHidden();
    }
    if (hasSomewhereToGo && !phone) {
      await expect(row, `the row of links at ${width}px`).toBeVisible();
      for (const circle of await banner.locator(".who-circle").all()) {
        expect(await circle.boundingBox(), `the circle at ${width}px`).toMatchObject({ width: 40, height: 40 });
      }
    }
    const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(pageWidth, `the page's width at ${width}px`).toBeLessThanOrEqual(width);
  }
  if (before) await page.setViewportSize(before);
}

/** Signs out as a player does: their profile, from the circle or the menu, and Sign out is at its foot. */
export async function signOut(page: Page): Promise<void> {
  await goToProfile(page);
  await page.getByRole("button", { name: "Sign out" }).click();
}

/** The path alone: coming back from a link can leave an empty "#" on the address. */
export const onPath = (page: Page, path: string) => expect(page).toHaveURL((url) => url.pathname === path);

/**
 * Opens the organize page's "More for today" row, where the sections this phase of the
 * night doesn't lead with are folded. Leaves it open if it is open already, and does nothing
 * before round 1, when nothing is folded.
 */
export async function openMore(page: Page): Promise<void> {
  const more = page.locator("details.organize-more");
  if ((await more.count()) > 0 && (await more.getAttribute("open")) === null) await more.locator("> summary").click();
}
