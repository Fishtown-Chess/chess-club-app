import { expect, test } from "@playwright/test";
import { signInLink } from "./mailbox";
import {
  AGREE_FIRST,
  agreement,
  agreeToTheRulesAndTerms,
  askForEmail,
  expectNowhereToGo,
  expectOneRowHeader,
  header,
  menuButton,
  onPath,
  openMenu,
  signInByCode,
  signInByLink,
  signOut,
} from "./signing-in";

// Signs in for real against the local stack: ask for a link on the sign-in screen, read the
// email from Mailpit, open the link. Needs `supabase start` and the build made with its settings;
// see apps/web/README.md. Without them the build has no sign-in form, so these tests skip.
test.skip(!process.env.VITE_SUPABASE_URL, "No Supabase settings: run `supabase start` and fill in apps/web/.env.local");

// Each test asks for its own emails, so they can run side by side.
test.describe.configure({ mode: "parallel" });

const ORGANIZER = { email: "priya.raman@example.com", name: "Priya Raman" };

/** The session's own read of the player's name (src/auth/supabase-auth.ts), and no other. */
const theSessionsName = (url: URL) =>
  url.pathname.endsWith("/rest/v1/profiles") && url.searchParams.get("select") === "display_name,confirmed_at";

test("a new address gets an account and is asked for a name", async ({ page }) => {
  const address = `new.player.${Date.now()}.${test.info().workerIndex}@example.com`;
  await signInByLink(page, address);

  // A new account starts on the profile screen with a made-up name.
  await onPath(page, "/me");
  await expect(page.getByRole("heading", { name: "What should we call you?" })).toBeVisible();
  // Its header has no links and no menu yet, and is the same short row as everyone's.
  await expectNowhereToGo(page);
  await expectOneRowHeader(page);

  // The session is kept across a reload.
  await page.reload();
  await expect(page.getByRole("heading", { name: "What should we call you?" })).toBeVisible();

  // The first save agrees to the rules and terms, or it is not sent.
  await page.getByLabel("Name").fill(ORGANIZER.name.toUpperCase());
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toHaveText(AGREE_FIRST);
  await expect(agreement(page)).toBeFocused();
  await agreeToTheRulesAndTerms(page);

  // A name another member already goes by is turned down, whatever the capitals.
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toContainText("Someone else here already goes by that name.");
  await onPath(page, "/me");

  // A name of their own, different on every run: an earlier run's newcomer still has theirs.
  const name = `Newcomer ${Date.now()}.${test.info().workerIndex}`;
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(header(page).getByRole("link", { name })).toBeVisible();

  // Sign out is at the foot of the profile, not in the header.
  await expect(header(page).getByRole("button")).toHaveCount(0);

  // Signing out lands on the sign-in screen, and the session is gone after a reload.
  await signOut(page);
  await onPath(page, "/sign-in");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(header(page)).toHaveCount(0);
});

test("a seeded organizer signs in, out and in again", async ({ page }) => {
  await signInByLink(page, ORGANIZER.email);

  // A player who has saved their profile lands on the home screen.
  await onPath(page, "/");
  await expect(header(page).getByRole("link", { name: ORGANIZER.name })).toBeVisible();
  await expect(header(page).getByRole("link", { name: "Organize" })).toBeVisible();
  await expect(header(page).getByRole("link", { name: "People and roles" })).toHaveCount(0);
  await expectOneRowHeader(page);

  await signOut(page);
  await onPath(page, "/sign-in");

  await signInByLink(page, ORGANIZER.email);
  await onPath(page, "/");
  await expect(header(page).getByRole("link", { name: ORGANIZER.name })).toBeVisible();
});

// An admin has the most to go to: five links and their initials on a laptop, and on a
// phone the same one button as everyone, with two more rows in its menu. It is one row at any width.
test("the header is one short row on a phone and a sidebar on a laptop, even for an admin, and on a phone the menu has it all", async ({ page }) => {
  await signInByLink(page, "marcus.bell@example.com");
  await onPath(page, "/");
  for (const name of ["Meetup", "Season", "Roster", "Organize", "People and roles"]) await expect(header(page).getByRole("link", { name, exact: true })).toBeVisible();
  await expectOneRowHeader(page);

  // On a laptop he is his initials in a circle at the foot of the sidebar, with his name beside it.
  // The link says who he is.
  const circle = header(page).getByRole("link", { name: "Marcus Bell" });
  await expect(circle).toHaveAttribute("href", "/me");
  await expect(circle.getByText("MB")).toBeInViewport();
  // The page a player is on is marked for a screen reader, and raised in the sidebar where a row of
  // links underlined it: no red, which is for what is live or waiting.
  const meetup = header(page).getByRole("link", { name: "Meetup", exact: true });
  await expect(meetup).toHaveAttribute("aria-current", "page");
  await expect(meetup).toHaveCSS("text-decoration-line", "none");
  const raised = await meetup.evaluate((link) => getComputedStyle(link).backgroundColor);
  const flat = await header(page).getByRole("link", { name: "Season", exact: true }).evaluate((link) => getComputedStyle(link).backgroundColor);
  expect(raised).not.toBe(flat);

  // The roster: from the header, everyone by name, his own row marked, and a
  // name opens that player's card. Read from the database as any member reads it.
  await header(page).getByRole("link", { name: "Roster", exact: true }).click();
  await onPath(page, "/roster");
  await expect(page.getByRole("heading", { level: 1, name: "Roster" })).toBeVisible();
  await expect(page.getByText(/^\d+ members\. Tap a name for that player's card\.$/)).toBeVisible();
  const roster = page.locator(".club-roster");
  await expect(roster.getByRole("listitem").filter({ hasText: "Marcus Bell" })).toContainText("(you)");
  await expect(header(page).getByRole("link", { name: "Roster", exact: true })).toHaveAttribute("aria-current", "page");
  // By rating at a tap: the highest first, the order in the address, and still
  // there on the way back from a card.
  const ratings = async () => (await roster.locator('.club-roster-rating:not(.muted) [aria-hidden="true"]').allTextContents()).map(Number);
  const byName = await roster.getByRole("link").allTextContents();
  expect(byName).toEqual([...byName].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })));
  const order = page.getByRole("group", { name: "Order by" });
  await order.getByRole("link", { name: "Rating" }).click();
  await expect(page).toHaveURL(/\/roster\?by=rating$/);
  await expect(order.getByRole("link", { name: "Rating" })).toHaveAttribute("aria-current", "true");
  const byRating = await ratings();
  expect(byRating.length).toBeGreaterThan(5);
  expect(byRating).toEqual([...byRating].sort((a, b) => b - a));
  await roster.getByRole("link", { name: ORGANIZER.name, exact: true }).click();
  await expect(page).toHaveURL(/\/players\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: ORGANIZER.name })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/roster\?by=rating$/);
  // The roster is read again on the way back, so the rows are a moment behind the address: wait
  // for them, as a read straight away finds none on a slow runner.
  await expect.poll(ratings).toEqual(byRating);
  await meetup.click();
  await onPath(page, "/");

  // On a phone the links are gone and the button's menu has them: himself
  // first, every player's screens, then the two for running the club, the page he is on marked.
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(header(page)).toHaveCount(0);
  let menu = await openMenu(page);
  await expect(menu.getByRole("link").filter({ hasNotText: /^Blog/ })).toHaveText([/^MBMarcus Bell/, /^Meetup/, /^Season/, /^Roster/, /^Past meetups/, /^Organize/, /^People and roles/]);
  const who = menu.getByRole("link", { name: /^Marcus Bell/ });
  await expect(who).toHaveAttribute("href", "/me");
  await expect(who.getByText("MB")).toBeInViewport();
  const row = (name: string) => menu.getByRole("link", { name: new RegExp(`^${name}`) });
  await expect(row("Meetup")).toHaveAttribute("aria-current", "page");
  await expect(row("Meetup").locator(".menu-row-name")).toHaveCSS("text-decoration-line", "underline");
  await expect(row("Season").locator(".menu-row-name")).toHaveCSS("text-decoration-line", "none");
  // Every row is in reach on the smallest phone, and at least 48px tall (rule 6).
  for (const link of await menu.getByRole("link").all()) {
    await expect(link).toBeInViewport();
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  }
  // Escape closes it and the keyboard is back on the button.
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(menuButton(page)).toBeFocused();
  // His own row opens the profile, where Sign out is.
  menu = await openMenu(page);
  await who.click();
  await onPath(page, "/me");
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  // On the profile his row is the page he is on: the circle ringed in paper, and Meetup's row is not marked.
  menu = await openMenu(page);
  await expect(who).toHaveAttribute("aria-current", "page");
  await expect(who.locator(".who-circle")).toHaveCSS("border-top-width", "2px");
  // The ring is the text colour, whatever the club's theme makes that.
  const ring = await who.locator(".who-circle").evaluate((circle) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--text)";
    circle.appendChild(probe);
    const text = getComputedStyle(probe).color;
    probe.remove();
    return { border: getComputedStyle(circle).borderTopColor, text };
  });
  expect(ring.border).toBe(ring.text);
  await expect(row("Meetup")).not.toHaveAttribute("aria-current", "page");
  // The admin's one tool is a row of its own: no Admin page in between.
  await row("People and roles").click();
  await onPath(page, "/admin/people");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectOneRowHeader(page);

  // The database takes a name of up to 60 characters, though the profile form keeps a new one to 40.
  // The circle holds two letters whatever the length, and the link still reads the whole name out.
  const long = "Bartholomew Alexander Fitzgerald-Montgomery van der Westhuis";
  expect(long).toHaveLength(60);
  await page.route(theSessionsName, async (route) => {
    const response = await route.fetch();
    const body: unknown = await response.json();
    const named = (row: unknown) => ({ ...(row as object), display_name: long });
    await route.fulfill({ response, json: Array.isArray(body) ? body.map(named) : named(body) });
  });
  await page.reload();
  menu = await openMenu(page);
  await expect(menu.getByRole("link", { name: new RegExp(`^${long}`) }).getByText("BW")).toBeInViewport();
  await menu.getByRole("button", { name: "Close" }).click();
  await expect(menu).toHaveCount(0);
  // On a laptop the circle holds the same two letters, and the row is still one row.
  await expectOneRowHeader(page);
});

test("a link signs in the browser it is opened in, once", async ({ page, browser }) => {
  const address = "ellie.park@example.com";
  const link = signInLink(await askForEmail(page, address));

  // Opened somewhere else, say on a laptop after asking from a phone, the link signs in there.
  const elsewhere = await browser.newContext();
  const other = await elsewhere.newPage();
  await other.goto(link);
  await expect(header(other).getByRole("link", { name: "Ellie Park" })).toBeVisible();
  // A player's header is one row on a phone too.
  await expectOneRowHeader(other);
  await elsewhere.close();

  // The same link a second time is refused.
  await page.goto(link);
  await onPath(page, "/sign-in");
  await expect(page.getByText("That link has expired or was already used. Ask for a new one.")).toBeVisible();
  await expect(header(page)).toHaveCount(0);
});

// A page opened while signed out, say the season from a link a friend shared, is where the
// sign-in lands. The tab keeps where it was going; nothing about it rides in the email.
test("signing in by code goes on to the page the tab was opened for", async ({ page }) => {
  await page.goto("/season");
  await onPath(page, "/sign-in");
  await signInByCode(page, "hannah.osei@example.com");
  await onPath(page, "/season");
  await expect(header(page).getByRole("link", { name: "Hannah Osei" })).toBeVisible();
  await expect(header(page).getByRole("link", { name: "Season" })).toHaveAttribute("aria-current", "page");
});

test("the email's link comes back to the front door, and the tab goes on from there, once", async ({ page }) => {
  const address = "theo.lindqvist@example.com";
  await page.goto("/nights");
  await onPath(page, "/sign-in");
  // The link still names the site's front door and nothing else.
  const link = await signInByLink(page, address);
  expect(new URL(link).searchParams.get("redirect_to")).toBe(new URL(page.url()).origin);
  await onPath(page, "/nights");
  await expect(page.getByRole("heading", { level: 1, name: "Past meetups" })).toBeVisible();

  // "Sign out" is leaving: the next sign-in starts at the front door.
  await signOut(page);
  await onPath(page, "/sign-in");
  await signInByLink(page, address);
  await onPath(page, "/");
  await expect(header(page).getByRole("link", { name: "Theo Lindqvist" })).toBeVisible();
});
