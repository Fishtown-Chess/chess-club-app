import { expect as baseExpect, test, type Browser, type Page } from "@playwright/test";
import { agreeToTheRulesAndTerms, expectOneRowHeader, expectSignedIn, goTo, headerDot, onPath, signInByCode } from "./signing-in";

// A night with a limit and its waitlist, against the local stack, on phones:
// an organizer sets Spaces to 2, two players take them, a third sees "Join the waitlist" and their
// place, one of the two can't make it, and the third sees "You're in" on their next look, nobody
// having touched anything. Then the organizer moves a waiting player up, over the limit. On the way,
// an admin who is not on the list sees the dot in the header's first tab.
//
// The waitlist moves by itself only before a night starts, and the home screen shows a night that
// has not started only when no night is being played or has just closed. The rehearsal keeps one
// of those up for the rest of a run, and this night, full and with a waitlist, would change what
// the other files' players see. So this file runs alone, before them: its own project in
// playwright.config.ts, which the others wait for. It wants a freshly reset database, as the
// rehearsal does: the seed's open night starts two hours after the reset, and this one must start
// sooner to be the one on the home screen. At the end it moves its night to tomorrow, out of the way.
test.skip(!process.env.VITE_SUPABASE_URL, "No Supabase settings: run `supabase start` and fill in apps/web/.env.local");

const expect = baseExpect.configure({ timeout: 20_000 });
const CLUB_TIME_ZONE = "America/New_York";
const STAMP = Date.now().toString(36);
const NIGHT = `Full night ${STAMP}`;
const ORGANIZER = "priya.raman@example.com";

/** A day and a time on the club's clock, as the night form takes them. */
function clubClock(at: Date): { date: string; time: string } {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: CLUB_TIME_ZONE }).format(at);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: CLUB_TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
  return { date, time };
}

// Forty minutes from now, on a five-minute mark, so the night has not started while the test runs.
// Check-in opens twenty minutes before it (at midnight when that is the day before), so every phone
// is in the "before check-in" part of the evening, when saying you're coming is the thing to do.
const FIVE_MINUTES = 5 * 60_000;
const START = new Date(Math.ceil((Date.now() + 40 * 60_000) / FIVE_MINUTES) * FIVE_MINUTES);
const starts = clubClock(START);
const opensAt = clubClock(new Date(START.getTime() - 20 * 60_000));
const OPENS = opensAt.date === starts.date ? opensAt.time : "00:00";

/** A phone at 390 by 844, drawn at one pixel to a point, for screenshots that are read as they are. */
async function phone(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  return context.newPage();
}

/** Screenshots at 390 by 844 and 320 by 568, then back to 390. */
async function shoot(page: Page, name: string) {
  await page.screenshot({ path: test.info().outputPath(`${name}-390.png`) });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.screenshot({ path: test.info().outputPath(`${name}-320.png`) });
  await page.setViewportSize({ width: 390, height: 844 });
}

/** A new player: signs in by email, saves a name and agrees, and is told how the night works. */
async function newPlayer(browser: Browser, name: string): Promise<Page> {
  const page = await phone(browser);
  await signInByCode(page, `waitlist.${STAMP}.${name.toLowerCase().replace(/\W+/g, ".")}@example.com`);
  await onPath(page, "/me");
  await page.getByLabel("Name").fill(name);
  await agreeToTheRulesAndTerms(page);
  await page.getByRole("button", { name: "Save" }).click();
  await onPath(page, "/welcome");
  return page;
}

/** The player's line about the night: what the home screen says they can do now. */
const said = (page: Page) => page.locator(".tonight-you").getByRole("status").first();

test.describe.configure({ mode: "serial" });

let organizer: Page;
let nightPath = "";
const players: Record<"ada" | "ben" | "cy", Page> = {} as Record<"ada" | "ben" | "cy", Page>;
const ADA = `Ada ${STAMP}`;
const BEN = `Ben ${STAMP}`;
const CY = `Cy ${STAMP}`;

test("an organizer gives a night two spaces", async ({ browser }) => {
  test.setTimeout(120_000);
  organizer = await phone(browser);
  await signInByCode(organizer, ORGANIZER);
  // Signed in for sure, not only on the way, before going anywhere else.
  await expectSignedIn(organizer, "Priya Raman");
  await organizer.goto("/organize");
  await organizer.getByRole("link", { name: "New meetup" }).click();
  await organizer.getByLabel("Name").fill(NIGHT);
  await organizer.getByLabel("Date").fill(starts.date);
  await organizer.getByLabel("Starts", { exact: true }).fill(starts.time);
  await organizer.getByLabel("Check-in opens").fill(OPENS);
  await organizer.getByLabel("Check-in closes").fill("23:59");
  await organizer.getByLabel("Venue", { exact: true }).fill("The back room");
  // Only a night with a limit says how long it holds its spaces after the start.
  await expect(organizer.getByLabel("Hold spaces after the start")).toHaveCount(0);
  await organizer.getByLabel("Spaces").fill("2");
  // Five minutes unless the organizer says otherwise. The night here never starts while the test
  // runs, so every step below is before the release whatever the grace.
  await expect(organizer.getByLabel("Hold spaces after the start")).toHaveValue("5");
  await shoot(organizer, "night-form-spaces");
  await organizer.getByRole("button", { name: "Save as draft" }).click();
  await expect(organizer.getByRole("heading", { level: 1, name: NIGHT })).toBeVisible();
  nightPath = new URL(organizer.url()).pathname;
  await organizer.getByRole("button", { name: "Open it" }).click();
  await expect(organizer.getByRole("status").filter({ hasText: "Open. Players see it on the Meetup screen." })).toBeVisible();
  await expect(organizer.getByText("0 of 2 spaces taken")).toBeVisible();
  // Before the night, how many members haven't said either way: every member with a saved
  // profile, as nobody has said anything about this night yet. The database counts them.
  await expect(organizer.locator(".organize-checkin").getByText(/^\d+ members haven't said\.$/)).toBeVisible();
});

// Before check-in, whoever is not on the list has the dot in the header: on a phone, on the
// menu's button. The header is still one row with nothing past the edge.
test("an admin who isn't on the list has the dot on Tonight, the header is still one row, and he can say he can't make it", async ({ browser }) => {
  test.setTimeout(60_000);
  const admin = await phone(browser);
  await signInByCode(admin, "marcus.bell@example.com");
  await onPath(admin, "/");
  await expect(admin.getByRole("heading", { name: NIGHT })).toBeVisible();
  // On a phone the dot is on the menu's button, read after its name.
  await expect(admin.getByRole("banner").getByRole("button", { name: "Menu Action needed", exact: true })).toBeVisible();
  await expect(headerDot(admin)).toBeVisible();
  await expectOneRowHeader(admin);
  await shoot(admin, "admin-not-on-the-list");
  // Not coming this week: said from the red card itself, with no "Count me in" first.
  // The card turns quiet and says so, and the dot goes; the database keeps the no.
  await admin.locator(".list-card").getByRole("button", { name: "Can't make it" }).click();
  await expect(said(admin)).toHaveText("You said you can't make it.");
  await expect(admin.locator(".list-card-label")).toHaveText("Not coming");
  await expect(headerDot(admin)).toHaveCount(0);
  await shoot(admin, "admin-cant-make-it");
  await admin.reload();
  await expect(said(admin)).toHaveText("You said you can't make it.");
  await expect(admin.getByRole("banner").getByRole("button", { name: "Menu", exact: true })).toBeVisible();
  await admin.context().close();
});

test("two players take the two spaces, and the third sees the waitlist and their place", async ({ browser }) => {
  test.setTimeout(180_000);
  players.ada = await newPlayer(browser, ADA);
  // "How the night works" says what a full night means, read from this night.
  await expect(players.ada.getByRole("listitem").nth(3)).toHaveText(
    /has 2 spaces\. Once they're taken, you can join the waitlist, and the first in line gets a space when someone can't make it\.$/,
  );
  await players.ada.getByRole("button", { name: "Got it" }).click();
  await expect(players.ada.getByRole("heading", { name: NIGHT }), "the seed's meetup starts first: run `supabase db reset` and try again").toBeVisible();
  // Not being on the list is said first, and the spaces under it. On a later visit the Coming
  // list has a second "Count me in from the list", so the card's button is named exactly.
  await expect(said(players.ada)).toHaveText("You're not on the list for this meetup yet. Are you coming?");
  await expect(players.ada.locator(".list-card")).toContainText(/2 of 2 spaces left\./);
  // A new player's first visit: the three steps above the card, the third still to do.
  const steps = players.ada.getByRole("list", { name: "Your first steps" });
  await expect(steps.getByRole("listitem")).toHaveText(["✓Account, done", "✓Your name, done", "3Count me in, still to do"]);
  await shoot(players.ada, "player-first-steps");
  await players.ada.getByRole("button", { name: "Count me in", exact: true }).click();
  await expect(said(players.ada)).toHaveText(/^You're on the list\./);
  await expect(steps).toHaveCount(0);

  players.ben = await newPlayer(browser, BEN);
  await players.ben.getByRole("button", { name: "Got it" }).click();
  await expect(players.ben.locator(".list-card")).toContainText(/1 of 2 spaces left\./);
  await players.ben.getByRole("button", { name: "Count me in", exact: true }).click();
  await expect(said(players.ben)).toHaveText(/^You're on the list\./);

  players.cy = await newPlayer(browser, CY);
  await players.cy.getByRole("button", { name: "Got it" }).click();
  const cy = players.cy;
  await expect(said(cy)).toHaveText("The meetup is full. Join the waitlist, and if a space opens up, it's yours.");
  await expect(cy.getByRole("button", { name: "Count me in", exact: true })).toHaveCount(0);
  // On a full night the third step is the card's button: joining the waitlist.
  await expect(cy.getByRole("list", { name: "Your first steps" }).getByRole("listitem").nth(2)).toHaveText("3Join the waitlist, still to do");
  await shoot(cy, "player-join-the-waitlist");
  await cy.getByRole("button", { name: "Join the waitlist", exact: true }).click();
  await expect(said(cy)).toHaveText("You're 1st on the waitlist.");
  await expect(cy.getByRole("button", { name: "Take me off the waitlist", exact: true })).toBeVisible();
  await shoot(cy, "player-on-the-waitlist");

  // The organizer sees it as the database counts it.
  await organizer.goto(nightPath);
  await expect(organizer.getByText("2 of 2 spaces taken · 1 waiting")).toBeVisible();
  await expect(organizer.getByRole("heading", { name: "Waiting · 1" })).toBeVisible();
  await expect(organizer.getByRole("button", { name: `Move up: ${CY}` })).toBeVisible();
});

test("one of the two can't make it, and the first waiting player is in without anyone doing anything", async () => {
  test.setTimeout(90_000);
  const ada = players.ada;
  await ada.getByRole("button", { name: "Can't make it", exact: true }).click();
  // The no is kept: the card says so, quietly, and nothing asks her to count in.
  await expect(said(ada)).toHaveText("You said you can't make it.");
  await expect(ada.locator(".list-card")).toHaveClass(/on-list/);
  await expect(ada.locator(".list-card-label")).toHaveText("Not coming");
  await expect(ada.locator(".list-card")).toContainText("Changed your mind? The meetup is full now, so you'd join the waitlist.");
  await expect(headerDot(ada)).toHaveCount(0);
  await expect(ada.getByText("You: not on the list yet")).toHaveCount(0);
  await shoot(ada, "player-not-coming");
  // Not on any other page, and not after a reload: the database keeps it.
  await goTo(ada, "Season");
  await onPath(ada, "/season");
  await expect(ada.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(ada.getByRole("link", { name: /Not on the list/ })).toHaveCount(0);
  await expect(headerDot(ada)).toHaveCount(0);
  await ada.reload();
  await expect(ada.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(ada.getByRole("link", { name: /Not on the list/ })).toHaveCount(0);
  await expect(ada.getByRole("banner").getByRole("button", { name: "Menu", exact: true })).toBeVisible();
  await goTo(ada, "Meetup");
  await expect(said(ada)).toHaveText("You said you can't make it.");
  // Cy's next visit.
  await players.cy.reload();
  await expect(said(players.cy)).toHaveText(/^You're in: a space opened up, and it's yours\./);
  await expect(players.cy.getByRole("button", { name: "Can't make it", exact: true })).toBeVisible();
  await shoot(players.cy, "player-youre-in");
  await organizer.reload();
  await expect(organizer.getByText("2 of 2 spaces taken", { exact: true })).toBeVisible();
});

test("the organizer moves a waiting player up, over the limit, after asking", async () => {
  test.setTimeout(60_000);
  // Ada changes her mind, from the quiet card: the night has filled, so it is the waitlist.
  await players.ada.locator(".list-card").getByRole("button", { name: "Join the waitlist", exact: true }).click();
  await expect(said(players.ada)).toHaveText("You're 1st on the waitlist.");
  await expect(players.ada.locator(".list-card-label")).toHaveText("On the waitlist");
  await organizer.reload();
  await expect(organizer.getByText("2 of 2 spaces taken · 1 waiting")).toBeVisible();
  await organizer.getByRole("button", { name: `Move up: ${ADA}` }).click();
  const sheet = organizer.getByRole("alertdialog", { name: `Move ${ADA} up into a space?` });
  await expect(sheet).toContainText("All 2 spaces are taken, so this takes the meetup over its limit.");
  await expect(sheet).toContainText("It goes in the audit log.");
  await shoot(organizer, "organizer-move-up");
  await sheet.getByRole("button", { name: "Move up" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(organizer.getByText("3 of 2 spaces taken", { exact: true })).toBeVisible();
  await expect(organizer.getByRole("heading", { name: /^Waiting/ })).toHaveCount(0);
  await organizer.screenshot({ path: test.info().outputPath("organizer-night-390-full.png"), fullPage: true });
  await players.ada.reload();
  await expect(said(players.ada)).toHaveText(/^You're in: a space opened up, and it's yours\./);
});

test("the night moves to tomorrow, out of the other files' way", async () => {
  test.setTimeout(60_000);
  const tomorrow = clubClock(new Date(START.getTime() + 24 * 3_600_000)).date;
  await organizer.goto(nightPath);
  await organizer.getByRole("link", { name: "Change it" }).click();
  await organizer.getByLabel("Date").fill(tomorrow);
  await organizer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(organizer.getByRole("heading", { level: 1, name: NIGHT })).toBeVisible();
  await players.cy.goto("/");
  // No longer the night the screen is about. It may still be listed under it, as a meetup coming up.
  await expect(players.cy.getByRole("heading", { level: 1, name: NIGHT })).toHaveCount(0);
});
