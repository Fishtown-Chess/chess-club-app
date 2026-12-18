import { expect, test, type Page } from "@playwright/test";
import { agreeToTheRulesAndTerms, expectNowhereToGo, expectSignedIn, goTo, menuButton, onPath, signInByCode } from "./signing-in";

// The signed-in tests need the local stack and a .env.local pointing at it.
test.skip(!process.env.VITE_SUPABASE_URL, "No Supabase settings: run `supabase start` and fill in apps/web/.env.local");

// Rule 5: a role changes only after a question in a sheet from the bottom of the
// screen. It is the app's one sheet for big confirmations (lib/Sheet.tsx), which closing a night
// uses too: the page behind is dimmed and out of reach, Tab stays in the sheet, Escape, "Not now"
// and a tap on the page close it, and the keyboard goes back to what opened it.
const ADMIN = "marcus.bell@example.com";
// A seeded player no other test signs in as or counts. She is a player again by the end.
const PLAYER = "Nora Quinn";
const PHONE = { width: 390, height: 844 };

/**
 * The admin's people screen, as an admin gets there: "People and roles", a row of the menu on a
 * phone, which these tests are, and a link of the sidebar on a laptop.
 */
async function goToPeople(page: Page) {
  await goTo(page, "People and roles");
  await onPath(page, "/admin/people");
}

test("an admin is asked in a sheet before a role changes, and can leave it without a change every way", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await signInByCode(page, ADMIN);
  await onPath(page, "/");
  await goToPeople(page);
  await page.getByLabel("Find a person").fill("Nora");
  const players = page.getByRole("list", { name: /^Players · / });
  const running = page.getByRole("list", { name: /^Runs the meetup · / });
  await expect(players.getByText(PLAYER, { exact: true })).toBeVisible();

  const change = page.getByRole("button", { name: `Change role for ${PLAYER}` });
  const asking = page.getByRole("alertdialog", { name: `Make ${PLAYER} an organizer?` });
  await change.click();
  await expect(asking).toBeVisible();
  await expect(asking).toContainText("Nora will be able to check people in, pair rounds, settle results and close meetups.");
  // At the foot of the screen, over the page, which is dimmed and can't be reached.
  // Once it has risen: a sheet takes 200ms to come up, so the look is asked again until it is there.
  await expect.poll(async () => {
    const box = await asking.boundingBox();
    return box ? Math.round(box.y + box.height) : null;
  }).toBe(PHONE.height);
  await expect(page.locator("#root")).toHaveAttribute("inert", "");
  await expect(page.locator(".sheet-dim")).toBeVisible();

  // Tab goes round the sheet's two buttons, both ways, and never out to the page.
  const yes = asking.getByRole("button", { name: "Make organizer" });
  const notNow = asking.getByRole("button", { name: "Not now" });
  await page.keyboard.press("Tab");
  await expect(yes).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(notNow).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(yes).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(notNow).toBeFocused();

  // Escape closes it, and the keyboard is back on the row.
  await page.keyboard.press("Escape");
  await expect(asking).toBeHidden();
  await expect(change).toBeFocused();
  await expect(page.locator("#root")).not.toHaveAttribute("inert");
  // So does "Not now".
  await change.click();
  await notNow.click();
  await expect(asking).toBeHidden();
  await expect(change).toBeFocused();
  // And a tap on the dimmed page above it.
  await change.click();
  await page.mouse.click(PHONE.width / 2, 120);
  await expect(asking).toBeHidden();
  // Nothing was written by any of them.
  await expect(players.getByText(PLAYER, { exact: true })).toBeVisible();
  await expect(running.getByText(PLAYER, { exact: true })).toHaveCount(0);

  // Going ahead makes her an organizer: she is among those who run the night, and the keyboard
  // is on her row there.
  await change.click();
  await yes.click();
  await expect(asking).toBeHidden();
  await expect(running.getByText(PLAYER, { exact: true })).toBeVisible();
  await expect(running.getByText("Organizer").filter({ visible: true })).toBeVisible();
  await expect(change).toBeFocused();
  await expect(page.getByText(`Marcus Bell made ${PLAYER} an organizer.`).first()).toBeVisible();

  // And back, so the seed is as it was for the next run.
  await change.click();
  const removing = page.getByRole("alertdialog", { name: `Remove ${PLAYER} as an organizer?` });
  await removing.getByRole("button", { name: "Remove organizer" }).click();
  await expect(removing).toBeHidden();
  await expect(players.getByText(PLAYER, { exact: true })).toBeVisible();
});

// Bans, here rather than in a file of their own: the seed's one admin signs in
// for both tests, and a second request for his code at the same moment would spoil the first.
// The seed's open night, whose check-in is open for six hours after `supabase db reset`.
const SEEDED_NIGHT = "c0000000-0000-4000-8000-000000000002";

/**
 * A call to the database's API as whoever is signed in on `page`, with their own session, as the
 * app's client makes it: what the browser could send whatever the screens show.
 */
async function asSignedIn(page: Page, path: string, init: { method?: string; body?: unknown } = {}) {
  return await page.evaluate(
    async ({ url, key, path, init }) => {
      const stored = Object.keys(localStorage).find((name) => /^sb-.*-auth-token$/.test(name));
      const session = JSON.parse(localStorage.getItem(stored ?? "") ?? "{}") as { access_token?: string };
      // "fn:<name>" is an edge function, as a sign-up is made now; anything else a table.
      const address = path.startsWith("fn:") ? `${url}/functions/v1/${path.slice(3)}` : `${url}/rest/v1/${path}`;
      const response = await fetch(address, {
        method: init.method ?? "GET",
        headers: {
          apikey: key,
          Authorization: `Bearer ${session.access_token ?? ""}`,
          "Content-Type": "application/json",
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        // A call that hangs says so here, not as the whole test running out of time.
        signal: AbortSignal.timeout(20_000),
      });
      return { status: response.status, body: await response.text() };
    },
    { url: process.env.VITE_SUPABASE_URL!, key: process.env.VITE_SUPABASE_ANON_KEY!, path, init },
  );
}

/** The id of whoever is signed in on `page`, from the session the app keeps. */
async function signedInId(page: Page): Promise<string> {
  return await page.evaluate(() => {
    const stored = Object.keys(localStorage).find((name) => /^sb-.*-auth-token$/.test(name));
    return (JSON.parse(localStorage.getItem(stored ?? "") ?? "{}") as { user?: { id?: string } }).user?.id ?? "";
  });
}

/**
 * Signs the seeded admin in. sign-in.e2e.ts signs him in too, at the same time: a request for an
 * email too soon after its one is refused, and a later request spoils the code of an earlier one.
 * Either way, he asks again.
 */
async function signInAsAdmin(page: Page) {
  // On these phones the header's sign of someone signed in is the menu's button.
  const signedIn = menuButton(page);
  const turnedDown = page.getByText(/That code doesn't match/);
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await signInByCode(page, ADMIN);
    } catch (error) {
      // No email came, or the screen refused to ask: still on the sign-in screen, so ask again.
      if (attempt === 3) throw error;
      await page.waitForTimeout(2_000);
      continue;
    }
    // Signing in reads the session, then the home screen: slow beside the rehearsal's phones.
    await expect(signedIn.or(turnedDown)).toBeVisible({ timeout: 20_000 });
    if (await signedIn.isVisible()) return;
    await page.waitForTimeout(2_000);
  }
  throw new Error("The admin's sign-in code was turned down three times");
}

test("an admin bans a player for 30 days, the player sees the suspended page and cannot check in, and the admin lifts it", async ({
  browser,
}) => {
  // Two people sign in by email and each page is loaded a few times, beside the rehearsal's phones.
  test.setTimeout(120_000);
  const playerContext = await browser.newContext({ viewport: PHONE });
  const adminContext = await browser.newContext({ viewport: PHONE });
  const player = await playerContext.newPage();
  const admin = await adminContext.newPage();
  try {
    // A new player, so no other test's night or count is touched.
    const stamp = Date.now().toString(36);
    const name = `Banned ${stamp}`;
    await signInByCode(player, `ban.${stamp}.${test.info().workerIndex}@example.com`);
    await onPath(player, "/me");
    await player.getByLabel("Name").fill(name);
    await agreeToTheRulesAndTerms(player);
    await player.getByRole("button", { name: "Save" }).click();
    await onPath(player, "/welcome");
    await player.getByRole("button", { name: "Got it" }).click();
    await onPath(player, "/");
    await expectSignedIn(player, name);
    // They say they're coming to the night that is open.
    const playerId = await signedInId(player);
    expect(playerId).not.toBe("");
    const signUp = await asSignedIn(player, "fn:sign-up", { method: "POST", body: { eventId: SEEDED_NIGHT, userId: playerId } });
    expect(signUp.status, signUp.body).toBe(200);

    // The admin finds them on People and bans them for 30 days, the sheet's own length.
    await signInAsAdmin(admin);
    await goToPeople(admin);
    await admin.getByLabel("Find a person").fill(name);
    await admin.getByRole("button", { name: `Ban from the club for ${name}` }).click();
    const asking = admin.getByRole("alertdialog", { name: `Ban ${name} from the club?` });
    await expect(asking).toBeVisible();
    await expect(asking).toContainText("They won't see why.");
    // Nothing is written on the first tap: a ban needs a reason.
    await asking.getByRole("button", { name: "Ban from the club" }).click();
    await expect(asking.getByRole("alert")).toHaveText("Say why, in a sentence. Only admins will read it.");
    await asking.getByLabel("Why").fill("Shouted at an opponent after the game, twice.");
    await asking.getByLabel("Which rule, if one fits").selectOption("no-harassment");
    await admin.screenshot({ path: test.info().outputPath("ban-sheet.png") });
    await asking.getByRole("button", { name: "Ban from the club" }).click();
    await expect(asking).toBeHidden();
    const banned = admin.getByRole("list", { name: /^Banned · / });
    await expect(banned.locator("bdi", { hasText: name })).toBeVisible();
    await expect(banned.getByText(/^Until \d{1,2} [A-Z][a-z]+( \d{4})?$/)).toBeVisible();
    await expect(banned.getByText("Shouted at an opponent after the game, twice.")).toBeVisible();
    await expect(admin.getByRole("button", { name: `Lift the ban on ${name}` })).toBeFocused();
    await admin.screenshot({ path: test.info().outputPath("banned-group.png") });

    // Their sign-up has gone, so the space can go to someone else.
    const signUps = await asSignedIn(player, `event_signups?select=event_id&user_id=eq.${playerId}`);
    expect(JSON.parse(signUps.body)).toEqual([]);

    // On their next visit, the player sees until when and how to write to the club, and nothing else.
    await player.reload();
    await expect(player.getByRole("heading", { level: 1 })).toHaveText(/^Your account is suspended until \d{1,2} [A-Z][a-z]+( \d{4})?$/);
    await expect(player.getByRole("link", { name: "hello@rookwood.example.com" })).toBeVisible();
    await expectNowhereToGo(player);
    await expect(player.getByRole("button", { name: "Check in" })).toHaveCount(0);
    await player.screenshot({ path: test.info().outputPath("suspended.png") });
    // Whatever the browser sends, the database refuses their check-in.
    const checkIn = await asSignedIn(player, "event_checkins", { method: "POST", body: { event_id: SEEDED_NIGHT, user_id: playerId } });
    expect(checkIn.status).toBeGreaterThanOrEqual(400);
    expect(JSON.parse(checkIn.body)).toMatchObject({ code: "FSB01" });
    // They still read their own profile and games.
    await player.getByRole("link", { name: "Your profile and games" }).click();
    await onPath(player, "/me");
    // The profile is headed with the player's name.
    await expect(player.getByRole("heading", { level: 1, name })).toBeVisible();

    // The admin lifts the ban, after a second tap.
    await admin.getByRole("button", { name: `Lift the ban on ${name}` }).click();
    const lifting = admin.getByRole("alertdialog", { name: `Lift the ban on ${name}?` });
    await lifting.getByRole("button", { name: "Lift the ban" }).click();
    await expect(lifting).toBeHidden();
    // The name itself, not the one a screen reader is given on the row's buttons.
    await expect(admin.getByRole("list", { name: /^Players · / }).locator("bdi", { hasText: name })).toBeVisible();

    // The player is back: the app as before, and the database lets them say they're coming.
    await player.goto("/");
    await expectSignedIn(player, name);
    await expect(player.getByText(/Your account is suspended/)).toHaveCount(0);
    const again = await asSignedIn(player, "fn:sign-up", { method: "POST", body: { eventId: SEEDED_NIGHT, userId: playerId } });
    expect(again.status, again.body).toBe(200);
    // And off again, so the seeded night is as it was.
    const off = await asSignedIn(player, `event_signups?event_id=eq.${SEEDED_NIGHT}&user_id=eq.${playerId}`, { method: "DELETE" });
    expect(off.status, off.body).toBe(204);
  } finally {
    await playerContext.close();
    await adminContext.close();
  }
});
