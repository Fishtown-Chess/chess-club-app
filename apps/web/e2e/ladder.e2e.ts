import { devices, expect as baseExpect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { agreeToTheRulesAndTerms, expectSignedIn, onPath, signInByCode, signInByLink } from "./signing-in";
import { readCard } from "./small-room";

// One Ladder night, played out against the local stack, modelled on the
// rehearsal and its small room: one phone-sized browser per person. An organizer (Jamal Carter,
// from the seed) makes a Ladder season and a night in it, and opens it. Eight new players sign in,
// set up their profiles with outside ratings far enough apart that seating has nothing to decide,
// and check in. The organizer reads the seating the server would make, seats the quads, takes the
// seating back, and seats them again. Each player finds their board and colour, and their quad, on
// their own phone; in every game the higher rated player reports a win, so each quad's table is
// known: the top player of each quad first and the lowest last. The organizer closes the night,
// and the ladder shows Quad 2's winner up and Quad 1's last place down.
//
// Needs `supabase start` with the edge functions served (seat-quads and close-night), and the build
// made with the stack's settings; see apps/web/README.md. It runs after every other file, as its own
// Playwright project (playwright.config.ts): its night starts early in the day, so while it is open
// it is the night every phone's home screen shows, and it must not take the rehearsal's from it.
test.skip(!process.env.VITE_SUPABASE_URL, "No Supabase settings: run `supabase start` and fill in apps/web/.env.local");

// No retries: a second try would seat a second night on top of the first.
test.describe.configure({ mode: "serial", retries: 0 });

const expect = baseExpect.configure({ timeout: 20_000 });

const CLUB_TIME_ZONE = "America/New_York";
const clubToday = (): string => new Intl.DateTimeFormat("en-CA", { timeZone: CLUB_TIME_ZONE }).format(new Date());
const plusDays = (date: string, days: number): string => {
  const at = new Date(`${date}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
};
/** Started already, so it is the night being played; and not long ago, so it is still today's. */
const clubStart = (): string => {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: CLUB_TIME_ZONE, hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  return `${String(Math.max(0, hour - 2)).padStart(2, "0")}:00`;
};

const STAMP = Date.now().toString(36);
const SEASON = `Ladder season ${STAMP}`;
const NIGHT = `Ladder night ${STAMP}`;
const ORGANIZER = { name: "Jamal Carter", address: "jamal.carter@example.com" };

interface Person {
  name: string;
  rating: number;
  page: Page;
}

// Two quads of four, by club rating on the season's first night: the top four, then the rest.
const ROOM = [
  { name: "Lena Ford", rating: 1800 },
  { name: "Milo Grant", rating: 1700 },
  { name: "Nina Shah", rating: 1600 },
  { name: "Otto Berg", rating: 1500 },
  { name: "Pia Kerr", rating: 1400 },
  { name: "Quinn Lowe", rating: 1300 },
  { name: "Rafa Diaz", rating: 1200 },
  { name: "Suki Tran", rating: 1100 },
];
const QUAD_1 = ROOM.slice(0, 4).map((who) => who.name);
const QUAD_2 = ROOM.slice(4).map((who) => who.name);

const contexts: BrowserContext[] = [];
let organizer: Page;
let players: Person[] = [];
let nightPath = "";
let seasonId = "";

async function phone(browser: Browser): Promise<Page> {
  const baseURL = test.info().project.use.baseURL;
  const context = await browser.newContext({ ...devices["Pixel 7"], ...(baseURL ? { baseURL } : {}) });
  contexts.push(context);
  return context.newPage();
}

/** A new player signs in by email and sets up their profile, with the outside rating their club rating starts from. */
async function newPlayer(page: Page, who: { name: string; rating: number }, index: number): Promise<Person> {
  const address = `ladder.${STAMP}.${index}@example.com`;
  if (index % 2 === 1) await signInByCode(page, address);
  else await signInByLink(page, address);
  await onPath(page, "/me");
  await page.getByLabel("Name").fill(who.name);
  await page.getByLabel("Outside rating").fill(String(who.rating));
  await page.getByLabel("Where it's from").selectOption({ label: "Lichess rapid" });
  await agreeToTheRulesAndTerms(page);
  await page.getByRole("button", { name: "Save" }).click();
  await expectSignedIn(page, who.name);
  await onPath(page, "/welcome");
  await page.getByRole("button", { name: "Got it" }).click();
  await onPath(page, "/");
  return { ...who, page };
}

const card = (page: Page) => page.getByRole("status", { name: "Your game" });
const ratingOf = (name: string) => ROOM.find((who) => who.name === name)!.rating;

/** The organizer's night page, loaded afresh. */
async function organizerLooks() {
  await organizer.goto(nightPath);
  await expect(organizer.getByRole("heading", { name: NIGHT })).toBeVisible();
}

test.beforeAll(async ({ browser }) => {
  organizer = await phone(browser);
  players = [];
  for (const who of ROOM) players.push({ ...who, page: await phone(browser) });
});

test.afterAll(async () => {
  await Promise.all(contexts.map((context) => context.close()));
});

test("the organizer makes a Ladder season and a night in it, and everyone checks in", async () => {
  test.setTimeout(240_000);
  await signInByCode(organizer, ORGANIZER.address);
  await onPath(organizer, "/");
  players = await Promise.all(players.map((person, index) => newPlayer(person.page, person, index)));

  // The season: the Ladder can be picked.
  await organizer.goto("/organize");
  const seasons = organizer.locator("summary", { hasText: /^Seasons · / });
  await seasons.click();
  await organizer.getByRole("link", { name: "New season" }).click();
  await organizer.getByLabel("Name").fill(SEASON);
  await organizer.getByLabel("First day").fill(clubToday());
  await organizer.getByLabel("Last day").fill(plusDays(clubToday(), 56));
  await organizer.getByRole("radio", { name: "The Ladder" }).check();
  await expect(organizer.getByText("Quads of four by the ladder, three games each.", { exact: false })).toBeVisible();
  await organizer.getByRole("button", { name: "Save" }).click();
  await onPath(organizer, "/organize");
  await seasons.click();
  const seasonLink = organizer.getByRole("link", { name: new RegExp(SEASON) });
  seasonId = /\/organize\/seasons\/([0-9a-f-]{36})$/.exec((await seasonLink.getAttribute("href")) ?? "")?.[1] ?? "";
  expect(seasonId, "the season's link names its id").not.toBe("");

  // The night: in a Ladder season it is a Ladder night, with no rounds to plan.
  await organizer.getByRole("link", { name: "New meetup" }).click();
  await organizer.getByLabel("Name").fill(NIGHT);
  await organizer.getByLabel("Season").selectOption({ label: SEASON });
  await expect(organizer.getByRole("radio", { name: "The Ladder" })).toBeChecked();
  await expect(organizer.getByLabel("Rounds")).toHaveCount(0);
  await organizer.getByLabel("Date").fill(clubToday());
  await organizer.getByLabel("Starts", { exact: true }).fill(clubStart());
  await organizer.getByLabel("Check-in opens").fill("00:00");
  await organizer.getByLabel("Check-in closes").fill("23:59");
  await organizer.getByLabel("Venue", { exact: true }).fill("The back room");
  await organizer.getByLabel("Minutes", { exact: true }).fill("10");
  await organizer.getByLabel("+ sec").fill("0");
  await organizer.getByRole("button", { name: "Save as draft" }).click();
  await expect(organizer.getByRole("heading", { name: NIGHT })).toBeVisible();
  nightPath = new URL(organizer.url()).pathname;
  await organizer.getByRole("button", { name: "Open it" }).click();
  await expect(organizer.getByRole("status").filter({ hasText: "Open. Players see it on the Meetup screen." })).toBeVisible();

  for (const person of players) {
    await person.page.goto("/");
    await expect(person.page.getByRole("heading", { name: NIGHT })).toBeVisible();
    await person.page.getByRole("button", { name: "Check in", exact: true }).click();
    // Before seating, the night's line says when the quads come.
    await expect(person.page.getByRole("status").filter({ hasText: "You're checked in. Quads are seated when the organizer starts the meetup." })).toBeVisible();
  }
});

test("the organizer seats the quads, takes the seating back, and seats them again", async () => {
  test.setTimeout(120_000);
  await organizerLooks();
  const seat = organizer.getByRole("region", { name: "Seat the quads", exact: true });
  await expect(seat).toContainText("8 checked in, so 2 quads.");
  const preview = seat.getByRole("list", { name: "If seated now" });
  await expect(preview.getByRole("listitem")).toHaveText([
    `Quad 1: ${QUAD_1.slice(0, 3).join(", ")} and ${QUAD_1[3]}.`,
    `Quad 2: ${QUAD_2.slice(0, 3).join(", ")} and ${QUAD_2[3]}.`,
  ]);
  await seat.getByRole("button", { name: "Seat the quads" }).click();
  await expect(organizer.getByRole("region", { name: "Quad 1", exact: true })).toBeVisible();
  await expect(organizer.getByRole("region", { name: "Quad 2", exact: true })).toBeVisible();

  // Nobody has played: the seating can be taken back, after asking. Loaded afresh first: for a
  // moment after its sections change places the page takes no tap.
  await organizerLooks();
  await organizer.getByRole("button", { name: "Take the seating back, for a late arrival" }).click();
  await organizer.getByRole("button", { name: "Yes, take it back" }).click();
  await expect(organizer.getByRole("region", { name: "Seat the quads", exact: true }).getByRole("button", { name: "Seat the quads" })).toBeVisible();

  // Loaded afresh first: for a moment after its sections change places the page takes no tap.
  await organizerLooks();
  await organizer.getByRole("region", { name: "Seat the quads", exact: true }).getByRole("button", { name: "Seat the quads" }).click();
  await expect(organizer.getByRole("region", { name: "Quad 1", exact: true })).toContainText("Round 1 · Board 1");
  await expect(organizer.getByRole("region", { name: "Quad 2", exact: true })).toContainText("Round 1 · Board 3");
});

test("each player finds their board, colour and quad on their own phone", async () => {
  test.setTimeout(120_000);
  const boards = new Map<number, { white?: string; black?: string }>();
  for (const person of players) {
    await person.page.goto("/");
    const mine = card(person.page);
    await expect(mine).toBeVisible();
    const { board, colour, opponent } = await readCard(mine);
    const quad = QUAD_1.includes(person.name) ? QUAD_1 : QUAD_2;
    // A quad keeps its boards for the whole meetup: Quad 1 has 1 and 2, Quad 2 has 3 and 4.
    expect(QUAD_1.includes(person.name) ? [1, 2] : [3, 4]).toContain(board);
    expect(quad).toContain(opponent);
    const entry = boards.get(board) ?? {};
    entry[colour === "White" ? "white" : "black"] = person.name;
    boards.set(board, entry);
    // Their quad: who is in it, its table, and its three rounds.
    const label = QUAD_1.includes(person.name) ? "Quad 1" : "Quad 2";
    const yours = person.page.getByRole("region", { name: `Your quad · ${label}`, exact: true });
    await expect(yours).toContainText(`${person.name} (you)`);
    for (const other of quad) await expect(yours.getByRole("table")).toContainText(other);
    for (const round of [1, 2, 3]) await expect(yours.getByRole("region", { name: `${label}, round ${round}`, exact: true })).toBeVisible();
    await expect(yours).toContainText("Not every game has a result yet, so the order can still change.");
  }
  expect([...boards.keys()].sort()).toEqual([1, 2, 3, 4]);
  for (const [board, { white, black }] of boards) expect(white && black, `board ${board} has two players`).toBeTruthy();
});

test("the players report every game, and each card moves on to their next one", async () => {
  test.setTimeout(300_000);
  // Each pass, the higher rated player of every game on a card reports the win. A quad plays at its
  // own pace, so a card shows the player's first game with no result, whatever round the rest are in.
  let reported = 0;
  for (let pass = 0; pass < 4 && reported < 12; pass++) {
    for (const person of players) {
      await person.page.goto("/");
      const mine = card(person.page);
      await expect(mine).toBeVisible();
      const asks = person.page.getByRole("group", { name: /^when it ends$/i });
      if ((await asks.count()) === 0) continue;
      const { opponent } = await readCard(mine);
      if (ratingOf(opponent) > person.rating) continue;
      await person.page.getByRole("button", { name: "I won", exact: true }).click();
      await person.page.getByRole("button", { name: "Report it" }).click();
      reported += 1;
      // The card goes on to the next game, or says the last one is in.
      await expect(mine).not.toContainText(`Report that you beat ${opponent}?`);
    }
  }
  expect(reported, "all twelve games reported").toBe(12);

  // Every card is on the player's third game, with its result in; each quad's table is in order.
  for (const person of players) {
    await person.page.goto("/");
    await expect(person.page.locator(".tonight-round")).toHaveText("Round 3");
    const quad = QUAD_1.includes(person.name) ? QUAD_1 : QUAD_2;
    const label = QUAD_1.includes(person.name) ? "Quad 1" : "Quad 2";
    const table = person.page.getByRole("region", { name: `Your quad · ${label}`, exact: true }).getByRole("table");
    const names = (await table.getByRole("row").allTextContents()).slice(1).map((row) => quad.find((name) => row.includes(name)));
    expect(names, `${label} in order`).toEqual(quad);
  }
});

test("the organizer closes the night, and the ladder moves", async () => {
  test.setTimeout(120_000);
  await organizerLooks();
  // Every game is in: closing leads, and nothing holds it up.
  const close = organizer.getByRole("region", { name: "Close the meetup", exact: true });
  await expect(close.getByRole("button", { name: "Close the meetup" })).toBeEnabled();
  await close.getByRole("button", { name: "Close the meetup" }).click();
  const sheet = organizer.getByRole("alertdialog", {
    name: `Close ${NIGHT}? Each quad's winner moves up a quad and its last place down. A closed meetup can't be reopened in the app.`,
  });
  await sheet.getByRole("button", { name: "Close the meetup" }).click();
  await expect(organizer.getByRole("status").filter({ hasText: "Closed after 3 rounds." })).toBeVisible();

  // The ladder, from the season's page: Quad 2's winner up, Quad 1's last place down, the rest in their first week.
  const page = players[0]!.page;
  await page.goto(`/season/${seasonId}`);
  await expect(page.getByRole("heading", { level: 1, name: SEASON })).toBeVisible();
  await page.getByRole("link", { name: "The ladder" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "The ladder" })).toBeVisible();
  await expect(page.getByText(`Moves are from ${NIGHT}`, { exact: false })).toBeVisible();
  const band = (quad: number) => page.getByRole("region", { name: `Quad ${quad}`, exact: true });
  const order = async (quad: number) => (await band(quad).getByRole("row").allTextContents()).slice(1);
  const top = await order(1);
  const bottom = await order(2);
  expect(top.map((row) => ROOM.find((who) => row.includes(who.name))?.name)).toEqual([QUAD_1[0], QUAD_1[1], QUAD_1[2], QUAD_2[0]]);
  expect(bottom.map((row) => ROOM.find((who) => row.includes(who.name))?.name)).toEqual([QUAD_1[3], QUAD_2[1], QUAD_2[2], QUAD_2[3]]);
  await expect(band(1).getByRole("row").filter({ hasText: QUAD_2[0]! })).toContainText("Up");
  await expect(band(2).getByRole("row").filter({ hasText: QUAD_1[3]! })).toContainText("Down");
  await expect(band(1).getByRole("row").filter({ hasText: QUAD_1[0]! })).toContainText("First week");
  await expect(band(1).getByRole("row").filter({ hasText: `${QUAD_1[0]} (you)` })).toHaveCount(1);
  await page.screenshot({ path: test.info().outputPath("ladder.png"), fullPage: true });
});
