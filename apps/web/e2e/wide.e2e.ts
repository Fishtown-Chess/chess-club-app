import { expect, test, type Page } from "@playwright/test";
import { goTo, goToProfile } from "./signing-in";

// On a laptop, history goes wide, on the demo's Season 1, viewed as the
// player, Ellie Park, who hides her rating. The demo is built beside the real app and served
// on its own port (playwright.config.ts), so this needs no database. Screenshots at one pixel to a
// point, at the two laptop widths and the two phone widths, to be read as they are.
test.use({ baseURL: "http://localhost:4174", deviceScaleFactor: 1 });

const LAPTOPS = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
];
const PHONES = [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
];

/** The demo's Season page as its player sees it. */
async function seasonAsThePlayer(page: Page) {
  await page.goto("/");
  await page.getByLabel("View as").selectOption("player");
  await goTo(page, "Season");
  await expect(page.getByRole("heading", { level: 1, name: "Season 1" })).toBeVisible();
  return page.getByRole("table");
}

for (const size of LAPTOPS) {
  test(`at ${size.width}px the season's table takes the shell's width, with a column for each number`, async ({ page }) => {
    await page.setViewportSize(size);
    const table = await seasonAsThePlayer(page);
    await expect(table.getByRole("columnheader")).toHaveText(["#Place", "Player", "Meetups", "WWon", "DDrawn", "LLost", "Club rating", "Pts"]);
    // The shell is 960px with 24px either side, so the table is 912px; the player's place above it
    // keeps the phone's 400px column.
    expect((await table.boundingBox())?.width).toBe(912);
    expect((await page.locator(".your-place").boundingBox())?.width).toBe(400);
    // The record has columns now, so the season line under each name goes, for a screen reader too.
    await expect(page.locator(".season-line").first()).toBeHidden();
    const ellie = table.getByRole("row").filter({ has: page.getByRole("link", { name: "Ellie Park (you)" }) });
    await expect(ellie.getByRole("cell")).toHaveCount(8);
    // Her rating is hidden: its cell is empty, for her too. Everyone else's is there.
    await expect(ellie.getByRole("cell").nth(6)).toHaveText("");
    const dmitri = table.getByRole("row").filter({ has: page.getByRole("link", { name: "Dmitri Volkov" }) });
    await expect(dmitri.getByRole("cell").nth(6)).toHaveText(/^\d{3,4}$/);
    // The figures line up: mono, with tabular figures.
    expect(await dmitri.getByRole("cell").nth(6).evaluate((cell) => getComputedStyle(cell).fontVariantNumeric)).toBe("tabular-nums");
    await page.screenshot({ path: test.info().outputPath(`season-${size.width}.png`) });

    // A name opens that player's card: two panes, as the profile, the games on the right.
    await table.getByRole("link", { name: "Dmitri Volkov" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Dmitri Volkov" })).toBeVisible();
    const rating = (await page.getByRole("region", { name: "Club rating" }).boundingBox())!;
    const games = (await page.getByRole("region", { name: /^All games/ }).boundingBox())!;
    expect(rating.width).toBe(400);
    expect(games.x).toBe(rating.x + 400 + 24);
    await page.getByText(/^All games · /).click();
    await expect(page.getByRole("region", { name: /^All games/ }).getByRole("table")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`card-${size.width}.png`), fullPage: true });
  });
}

// Below 900px nothing changes: the phone's three columns, the season line under each name.
for (const size of PHONES) {
  test(`at ${size.width}px the season's table is the phone's, as it was`, async ({ page }) => {
    await page.setViewportSize(size);
    const table = await seasonAsThePlayer(page);
    await expect(table.getByRole("columnheader")).toHaveText(["#Place", "Player", "Pts"]);
    expect((await table.boundingBox())?.width).toBe(size.width - 48);
    await expect(page.locator(".season-line").first()).toBeVisible();
    await expect(page.locator(".season-line").first()).toHaveText(/^\d+ meetups? · \d+W \d+D \d+L/);
    const ellie = table.getByRole("row").filter({ has: page.getByRole("link", { name: "Ellie Park (you)" }) });
    await expect(ellie.getByRole("cell")).toHaveCount(3);
    await page.screenshot({ path: test.info().outputPath(`season-${size.width}.png`) });
    // A name opens that player's card: one column, and the record fits with nothing sideways.
    await table.getByRole("link", { name: "Dmitri Volkov" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Dmitri Volkov" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Record" }).getByRole("table")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
    await page.getByText(/^All games · /).click();
    await expect(page.locator(".card-game-list .card-game").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
    await page.screenshot({ path: test.info().outputPath(`card-${size.width}.png`), fullPage: true });
  });
}

/**
 * The demo's profile as its player, Ellie Park, sees it, with her first page of games: beside the
 * rating on a laptop, and on a phone a tap away, on the games' own page.
 */
async function profileAsThePlayer(page: Page, phone = false) {
  await page.goto("/");
  await page.getByLabel("View as").selectOption("player");
  // Her profile: the sidebar's circle on a laptop, the first row of the menu on a phone.
  await goToProfile(page);
  await expect(page.getByRole("heading", { level: 1, name: "Ellie Park" })).toBeVisible();
  const games = page.getByRole("region", { name: "Your games" });
  if (phone) {
    await expect(games).toBeHidden();
    await page.getByRole("region", { name: "Club rating" }).getByRole("link", { name: "Your games" }).click();
    await expect(page).toHaveURL(/\/me\/games$/);
    await expect(page.getByRole("heading", { level: 1, name: "Your games" })).toBeVisible();
  }
  await expect(games.getByRole("status")).toHaveText(/^Games 1 to 20 of \d+\.$/);
  return games;
}

// On a laptop the profile is two panes: the rating card, the season row and
// the form in the phone's 400px column on the left, and the games as a table on the right.
for (const size of LAPTOPS) {
  test(`at ${size.width}px the profile puts the games beside the rating, as a table`, async ({ page }) => {
    await page.setViewportSize(size);
    const games = await profileAsThePlayer(page);
    const rating = page.getByRole("region", { name: "Club rating" });
    const table = games.getByRole("table", { name: "Your games" });
    await expect(table.getByRole("columnheader")).toHaveText(["Date", "Meetup", "RdRound", "Opponent", "Colour", "Result", "ChangeRating change"]);
    // The list by night is out of the page, for a screen reader too: each game is heard once.
    await expect(games.locator(".history-list")).toBeHidden();
    await expect(table.getByRole("row")).toHaveCount(21);
    // The left pane is the form's 400px column; the games start 24px to its right, from the top.
    const ratingBox = (await rating.boundingBox())!;
    const gamesBox = (await games.boundingBox())!;
    expect(ratingBox.width).toBe(400);
    expect((await page.getByLabel("Name at the board").boundingBox())?.width).toBe(400);
    expect(gamesBox.x).toBe(ratingBox.x + 400 + 24);
    expect(gamesBox.width).toBe(912 - 400 - 24);
    expect(gamesBox.y).toBeLessThan(ratingBox.y);
    // The season and the two days are one row over the table.
    const season = (await page.getByLabel("Season", { exact: true }).boundingBox())!;
    const to = (await page.getByLabel("To", { exact: true }).boundingBox())!;
    expect(to.y).toBe(season.y);
    // The figures line up: mono, with tabular figures.
    const change = table.getByRole("row").nth(1).getByRole("cell").last();
    await expect(change).toHaveText(/^[+−]?\d+$/);
    expect(await change.evaluate((cell) => getComputedStyle(cell).fontVariantNumeric)).toBe("tabular-nums");
    // At 1440 by 900 the rating card and the whole first page of games are in the window.
    if (size.width === 1440) {
      expect(ratingBox.y + ratingBox.height).toBeLessThanOrEqual(size.height);
      const last = (await table.getByRole("row").last().boundingBox())!;
      expect(last.y + last.height).toBeLessThanOrEqual(size.height);
    }
    await page.screenshot({ path: test.info().outputPath(`profile-${size.width}.png`) });

    // A night's name in the table opens that night.
    await table.getByRole("link").first().click();
    await expect(page).toHaveURL(/\/nights\//);
  });
}

// Below 900px the profile is one column, and the games are not on it: the row at
// the foot of the rating's card opens their own page, where they are listed by night.
for (const size of PHONES) {
  test(`at ${size.width}px the profile is one column, and its games are a page of their own`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("/");
    await page.getByLabel("View as").selectOption("player");
    await goToProfile(page);
    const rating = (await page.getByRole("region", { name: "Club rating" }).boundingBox())!;
    expect(rating.width).toBe(size.width - 48);
    await page.screenshot({ path: test.info().outputPath(`profile-${size.width}.png`), fullPage: true });
    const games = await profileAsThePlayer(page, true);
    await expect(games.getByRole("table")).toBeHidden();
    await expect(games.locator(".history-list")).toBeVisible();
    await expect(games.getByRole("listitem").first()).toHaveText(/^Round \d/);
    const gamesBox = (await games.boundingBox())!;
    expect(gamesBox.width).toBe(size.width - 48);
    // Nothing goes sideways, and the way back to the profile is at the top.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
    await expect(page.getByRole("link", { name: "Your profile" })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`games-${size.width}.png`), fullPage: true });
  });
}

// A past night goes wide too: the demo's Swiss night 3, 32 players over 5 rounds, as Ellie.
// The page is opened by its address, as the player's choice in "View as" outlives a reload.
async function pastNightAsThePlayer(page: Page) {
  await page.goto("/");
  await page.getByLabel("View as").selectOption("player");
  await page.goto("/nights");
  await page.getByRole("link", { name: /Swiss night 3/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Swiss night 3" })).toBeVisible();
  return page.getByRole("table");
}

const NIGHT_HEADERS = [
  "#Place",
  "Player",
  "R1Round 1",
  "R2Round 2",
  "R3Round 3",
  "R4Round 4",
  "R5Round 5",
  "Pts",
  "Median",
  "Solkoff",
  "Cumulative",
  "Opp. cumulative",
  "Between them",
  "Season",
];

for (const size of LAPTOPS) {
  test(`at ${size.width}px a past night's table has a column for each round and each tiebreak, and its rounds sit side by side`, async ({ page }) => {
    await page.setViewportSize(size);
    const table = await pastNightAsThePlayer(page);
    await expect(table.getByRole("columnheader")).toHaveText(NIGHT_HEADERS);
    await expect(table.getByRole("row")).toHaveCount(33);
    // The shell's whole width, and nothing sideways: every tiebreak is on the screen, with no "Show".
    const box = (await table.boundingBox())!;
    expect(box.width).toBe(912);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
    for (const header of ["Median", "Solkoff", "Cumulative", "Opp. cumulative", "Between them", "Season"]) {
      const cell = table.getByRole("columnheader", { name: header, exact: true });
      await expect(cell).toBeVisible();
      const at = (await cell.boundingBox())!;
      expect(at.x + at.width).toBeLessThanOrEqual(box.x + box.width + 0.5);
    }
    expect((await page.locator(".your-place").boundingBox())?.width).toBe(400);
    // Each round has its column, so the marks under each name go, for a screen reader too.
    await expect(page.locator(".standing-name ~ .marks").first()).toBeHidden();
    await expect(page.locator(".round-words").first()).toBeHidden();
    const ellie = table.getByRole("row").filter({ hasText: "Ellie Park (you)" });
    await expect(ellie.getByRole("cell")).toHaveCount(14);
    // A round's mark and the place of the player met; the tiebreaks in mono with tabular figures.
    await expect(ellie.getByRole("cell").nth(2).locator("[aria-hidden]")).toHaveText(/^[WDLB½+−·]\d*$/);
    expect(await ellie.getByRole("cell").nth(8).evaluate((cell) => getComputedStyle(cell).fontVariantNumeric)).toBe("tabular-nums");
    // The pairings: every round open, three across, and no folds.
    await expect(page.locator(".all-rounds > details")).toHaveCount(5);
    await expect(page.locator(".all-rounds > details").first()).toBeHidden();
    const rounds = page.locator(".round-across");
    await expect(rounds).toHaveCount(5);
    const [first, second, third, fourth] = await Promise.all([0, 1, 2, 3].map((i) => rounds.nth(i).boundingBox()));
    expect(first!.y).toBe(second!.y);
    expect(second!.y).toBe(third!.y);
    expect(fourth!.y).toBeGreaterThan(first!.y);
    await expect(rounds.first().getByRole("heading", { level: 3, name: "Round 1" })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`night-${size.width}.png`), fullPage: true });
  });
}

// Below 900px a past night is the phone's, as it was: four columns, the marks under each name, and
// every round folded.
for (const size of PHONES) {
  test(`at ${size.width}px a past night's table is the phone's, as it was`, async ({ page }) => {
    await page.setViewportSize(size);
    const table = await pastNightAsThePlayer(page);
    await expect(table.getByRole("columnheader")).toHaveText(["#Place", "Player", "Pts", "Season"]);
    expect((await table.boundingBox())?.width).toBe(size.width - 48);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
    await expect(page.locator(".standing-name ~ .marks").first()).toBeVisible();
    const ellie = table.getByRole("row").filter({ hasText: "Ellie Park (you)" });
    await expect(ellie.getByRole("cell")).toHaveCount(4);
    await expect(page.locator(".rounds-across")).toBeHidden();
    await expect(page.locator(".all-rounds > details").first()).toBeVisible();
    await expect(page.locator(".wide-note")).toBeHidden();
    await page.screenshot({ path: test.info().outputPath(`night-${size.width}.png`), fullPage: true });
  });
}

// The organizer's history goes wide too: past nights, the organizer's nights,
// who came back, what players said and People. Lists that stay lists, under headings for the eye,
// with a column for what a phone puts under each name. The night page and check-in keep the phone's
// column, and are not here.
const HISTORY_LAPTOP = { width: 1440, height: 900 };
const HISTORY_PHONE = { width: 390, height: 844 };

/** The demo, viewed as `who`, at `path`, once its heading is up. */
async function historyAs(page: Page, who: "organizer" | "admin", path: string, heading: string) {
  await page.goto("/");
  await page.getByLabel("View as").selectOption(who);
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
}

/** The headings over a wide list, in order. */
const headings = (page: Page, list: string) => page.locator(`.wide-head.${list} > span`);

test("at 1440px the past nights are a wide list: a column each for the day, the format, the rounds and the status", async ({ page }) => {
  await page.setViewportSize(HISTORY_LAPTOP);
  await historyAs(page, "organizer", "/nights", "Past meetups");
  await expect(headings(page, "night-columns")).toHaveText(["Date", "Meetup", "Format", "Rounds", "Status", ""]);
  const list = page.locator("ul.past-nights");
  expect((await list.boundingBox())?.width).toBe(912);
  // The day under the name gives way to the day's column: the row's name says it once.
  const row = list.getByRole("link").first();
  await expect(row).toHaveAccessibleName(/^Swiss night \d+ \w+day, \w+ \d+(, \d{4})? Swiss \d+ rounds? Closed$/);
  await expect(row.locator(".link-row-words .small")).toBeHidden();
  await page.screenshot({ path: test.info().outputPath("nights-1440.png"), fullPage: true });
});

test("at 1440px the organizer's nights are a wide list, with who came in a column, and the rest keeps its column", async ({ page }) => {
  await page.setViewportSize(HISTORY_LAPTOP);
  await historyAs(page, "organizer", "/organize", "Meetups");
  await expect(headings(page, "night-columns")).toHaveText(["Date", "Meetup", "Format", "Players", "Rounds", "Status", ""]);
  const past = page.getByRole("region", { name: "Past" });
  expect((await past.getByRole("list").boundingBox())?.width).toBe(912);
  await expect(past.getByRole("link").first()).toHaveAccessibleName(/^Swiss night \d+ \w+day, \w+ \d+(, \d{4})?, \d+:\d\d [AP]M Swiss \d+ played \d+ rounds? Closed$/);
  // The cells line up with their headings: Players over who came.
  const heading = await headings(page, "night-columns").nth(3).boundingBox();
  const cell = await past.getByRole("link").first().locator(".link-row-cell").nth(2).boundingBox();
  expect(cell?.x).toBe(heading?.x);
  // The door code is a form's button: it keeps the phone's column.
  expect((await page.getByRole("link", { name: "Print the door code" }).boundingBox())?.width).toBe(400);
  await page.screenshot({ path: test.info().outputPath("organize-1440.png"), fullPage: true });
});

test("at 1440px who came back has the day in a column, and a row a night of first-timers", async ({ page }) => {
  await page.setViewportSize(HISTORY_LAPTOP);
  await historyAs(page, "organizer", "/organize/came-back", "Who came back");
  const weeks = page.getByRole("region", { name: "Week by week" });
  await expect(weeks.getByRole("columnheader")).toHaveText(["Meetup", "Date", "Round one", "New", "Back", "Too soon"]);
  expect((await weeks.getByRole("table").boundingBox())?.width).toBe(912);
  await expect(weeks.locator(".season-line").first()).toBeHidden();
  await expect(headings(page, "came-back-columns")).toHaveText(["Meetup", "Who came", "First-timers", "How they heard"]);
  // A night's parts sit side by side: its heading and its first name start on one line.
  const night = page.locator(".came-back-names .said-night").first();
  const name = await night.getByRole("heading", { level: 3 }).boundingBox();
  const first = await night.getByRole("listitem").first().boundingBox();
  expect(Math.abs((first?.y ?? 0) - (name?.y ?? 0))).toBeLessThan(12);
  await page.screenshot({ path: test.info().outputPath("came-back-1440.png"), fullPage: true });
});

test("at 1440px what players said is a row a night, Great, Fine and Not great in columns, with no box for a note", async ({ page }) => {
  await page.setViewportSize(HISTORY_LAPTOP);
  await historyAs(page, "organizer", "/organize/feedback", "What players said");
  await expect(headings(page, "said-columns")).toHaveText(["Meetup", "Answered", "Great", "Fine", "Not great", "What they added"]);
  const night = page.locator(".said-nights .said-night").first();
  // The word under each figure is out of sight, but a screen reader still hears it.
  await expect(night.getByRole("term").first()).toHaveText("Great");
  expect((await night.getByRole("term").first().boundingBox())?.width).toBeLessThanOrEqual(1);
  // The club's note is gone from the app, and its box with it.
  await expect(page.getByLabel("A new note")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("feedback-1440.png"), fullPage: true });
});

test("at 1440px People is a row a person, a column for the role and the ban, and a role still changes only after asking", async ({ page }) => {
  await page.setViewportSize(HISTORY_LAPTOP);
  await historyAs(page, "admin", "/admin/people", "People");
  await expect(headings(page, "people-columns")).toHaveText(["Name", "Role", "Ban", ""]);
  const players = page.getByRole("list", { name: /^Players/ });
  expect((await players.boundingBox())?.width).toBe(912);
  const row = players.getByRole("listitem").first();
  await expect(row.locator(".person-cell")).toHaveText(["Player", "Not banned"]);
  // The organizers' role is its column, not a tag: heard once.
  const running = page.getByRole("list", { name: /^Runs the meetup/ });
  await expect(running.locator(".person-role").first()).toBeHidden();
  await expect(running.locator(".person-cell").first()).toBeVisible();
  // The search is a form: it keeps the phone's column.
  expect((await page.getByRole("searchbox", { name: "Find a person" }).boundingBox())?.width).toBeLessThanOrEqual(400);
  // Changing a role still asks first.
  await row.getByRole("button", { name: /^Change role/ }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Not now" }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await page.screenshot({ path: test.info().outputPath("people-1440.png"), fullPage: true });
});

// Below 900px nothing changes: no headings, no cells, the lines and the tags as they were.
test("at 390px the organizer's history is the phone's, as it was", async ({ page }) => {
  await page.setViewportSize(HISTORY_PHONE);
  await historyAs(page, "organizer", "/nights", "Past meetups");
  await expect(page.locator(".wide-head")).toBeHidden();
  const row = page.locator("ul.past-nights").getByRole("link").first();
  await expect(row).toHaveAccessibleName(/^Swiss night \d+ \w+day, \w+ \d+(, \d{4})?$/);
  await expect(row.locator(".link-row-cell").first()).toBeHidden();
  await page.screenshot({ path: test.info().outputPath("nights-390.png"), fullPage: true });

  await historyAs(page, "organizer", "/organize", "Meetups");
  await expect(page.locator(".wide-head")).toBeHidden();
  await expect(page.getByRole("region", { name: "Past" }).getByRole("link").first()).toHaveAccessibleName(/^Swiss night \d+ \w+day, \w+ \d+(, \d{4})?, \d+ played Closed$/);
  await page.screenshot({ path: test.info().outputPath("organize-390.png"), fullPage: true });

  await historyAs(page, "organizer", "/organize/came-back", "Who came back");
  const weeks = page.getByRole("region", { name: "Week by week" });
  await expect(weeks.getByRole("columnheader")).toHaveText(["Meetup", "Round one", "New", "Back", "Too soon"]);
  await expect(weeks.locator(".season-line").first()).toBeVisible();
  expect((await weeks.getByRole("table").boundingBox())?.width).toBe(HISTORY_PHONE.width - 48);
  await page.screenshot({ path: test.info().outputPath("came-back-390.png"), fullPage: true });

  await historyAs(page, "organizer", "/organize/feedback", "What players said");
  await expect(page.locator(".wide-head")).toBeHidden();
  await expect(page.locator(".said-nights .said-night").first().getByRole("term").first()).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("feedback-390.png"), fullPage: true });
});

test("at 390px People is the phone's, as it was: the role a tag among those who run the night, no columns", async ({ page }) => {
  await page.setViewportSize(HISTORY_PHONE);
  await historyAs(page, "admin", "/admin/people", "People");
  await expect(page.locator(".wide-head")).toBeHidden();
  const running = page.getByRole("list", { name: /^Runs the meetup/ });
  await expect(running.locator(".person-role").first()).toBeVisible();
  await expect(page.locator(".person-cell").first()).toBeHidden();
  await page.screenshot({ path: test.info().outputPath("people-390.png"), fullPage: true });
});
