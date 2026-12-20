import { devices, expect as baseExpect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { laterCheckInsNotOpenYet, pairedAWhileAgo } from "./clock";
import { doorAddress, scanDoorCode } from "./scan";
import { agreeToTheRulesAndTerms, closeWhosComing, expectDestination, expectSignedIn, onPath, openMore, signInByCode, signInByLink, whosComing } from "./signing-in";
import { requestedByesNight } from "./requested-byes";
import { sectionsNight } from "./sections-night";
import { readCard, smallRoomNight } from "./small-room";
import { socialMeetup } from "./social-meetup";

// A whole Swiss night, played out automatically against the local stack: the rehearsal on
// real phones, done first by machine, so the bugs between the screens turn up before the night.
//
// One browser per person, each the size of a phone. An organizer (Jamal Carter, from the seed)
// makes a season and a night and opens it. Eight players sign in by email, half by the link and
// half by the code, set up their profiles and check in. Round 1 has one result the opponent leaves
// to stand, one disputed and settled by the organizer, one no-show claim upheld, and one table with
// no phone, entered by the organizer. A reported result counts the moment it is reported:
// nobody confirms it and nothing waits; either player can say it's wrong until the night
// closes, and an organizer settles that. In round 2 a late arrival checks in and sits out, and once
// their game is over one player leaves. Round 3 is paired without the leaver and with the late
// arrival. The organizer closes the night, and everyone looks at the final table, the season table
// and their rating. Last, the players are asked how the night was, and the organizer reads the
// answers without a name.
//
// Each step checks what each person's screen says, not just that nothing broke. The steps share
// one night, so they run in order, and a failed step stops the rest.
//
// Needs `supabase start` with the edge functions served (pairing and closing are edge functions),
// and the build made with the stack's settings; see apps/web/README.md. Without the settings the
// build has no sign-in form, so this skips. It makes its own season, night and players, but its
// night starts at midnight in Rookwood, so it is the night the home screen shows (the open
// night that started first, then the closed night that started last). An earlier run's night, on
// the same day, gets in the way: run `supabase db reset` first. CI starts from an empty stack.
test.skip(!process.env.VITE_SUPABASE_URL, "No Supabase settings: run `supabase start` and fill in apps/web/.env.local");

// No retries: a second try would play a second night on top of the first.
test.describe.configure({ mode: "serial", retries: 0 });

// The screens hear the night's channel and look again when it changes, and every twenty seconds
// without it. Round 1 checks the channel once; elsewhere the players here reload,
// which is what a player coming back to the app does. A reload still has to fetch the night, and a pairing has to
// start the edge function, so allow more than the default five seconds.
const expect = baseExpect.configure({ timeout: 20_000 });

// The club's clock: the night's times are entered in it.
const CLUB_TIME_ZONE = "America/New_York";
const clubToday = (): string => new Intl.DateTimeFormat("en-CA", { timeZone: CLUB_TIME_ZONE }).format(new Date());
const plusDays = (date: string, days: number): string => {
  const at = new Date(`${date}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
};
// When the rehearsal's night starts, on the club's clock: two hours ago, or at midnight when the
// day is younger than that. It has to have started already, so it is the night being played and
// the home screen shows it ahead of the seed's. And it cannot have started long ago: a closed
// night leaves the home screen six hours after its start (CLOSED_NIGHT_STAYS_HOURS;
// it was twelve, and this start six hours ago), so a start between two and three hours back leaves
// the run three hours to see the final table.
const clubStart = (): string => {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: CLUB_TIME_ZONE, hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  return `${String(Math.max(0, hour - 2)).padStart(2, "0")}:00`;
};

const STAMP = Date.now().toString(36);
/** What Safari on an iPhone says it is. */
const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const SEASON = `Rehearsal season ${STAMP}`;
const NIGHT = `Rehearsal night ${STAMP}`;
const ROUNDS = 3;

const ORGANIZER = { name: "Jamal Carter", address: "jamal.carter@example.com" };

interface Person {
  name: string;
  /** The outside rating they give on their profile, which their club rating starts from. */
  rating: number;
  address: string;
  page: Page;
}

// Eight in the room from the start, and one who comes late. Ratings far enough apart that the
// pairing has no ties to break.
const ROOM = [
  { name: "Ada Quill", rating: 1800 },
  { name: "Ben Okafor", rating: 1700 },
  { name: "Cora Lindqvist", rating: 1600 },
  { name: "Dev Patel", rating: 1500 },
  { name: "Esme Novak", rating: 1400 },
  { name: "Felix Ortiz", rating: 1300 },
  { name: "Gwen Harlow", rating: 1200 },
  { name: "Hugo Brandt", rating: 1100 },
];
const LATE = { name: "Ivy Marsh", rating: 1450 };

// Everyone's browser, made once for the whole night.
const contexts: BrowserContext[] = [];
let organizer: Page;
let players: Person[] = [];
let late: Person;
let nightPath = "";

// What the night should come to, kept as it is played: points on the night, season points
// (10 a win, 6 a draw, 2 a loss, 10 a forfeit win, nothing for a forfeit loss: packages/rules),
// the games each player's rating moved on, and each player's games for the season table.
type Result = "1-0" | "0-1" | "1/2-1/2" | "+/-";
interface RatedGame {
  round: number;
  opponent: string;
  outcome: "Won" | "Drew" | "Lost";
  change: number;
}
const points = new Map<string, number>();
const seasonPoints = new Map<string, number>();
const record = new Map<string, { won: number; drew: number; lost: number }>();
const rated = new Map<string, RatedGame[]>();
/** The games decided by a no-show, by player: in their history, with no rating change. */
const forfeits = new Map<string, { round: number; opponent: string; outcome: "Bye: the opponent didn't come" | "Not there" }[]>();
const startRating = new Map<string, number>();

function scored(white: string, black: string, result: Result) {
  const add = (map: Map<string, number>, name: string, by: number) => map.set(name, (map.get(name) ?? 0) + by);
  const tally = (name: string, outcome: "won" | "drew" | "lost") => {
    const games = record.get(name) ?? { won: 0, drew: 0, lost: 0 };
    games[outcome] += 1;
    record.set(name, games);
  };
  if (result === "+/-") {
    add(points, white, 1);
    add(points, black, 0);
    add(seasonPoints, white, 10);
    add(seasonPoints, black, 0);
    return;
  }
  const whiteScore = result === "1-0" ? 1 : result === "0-1" ? 0 : 0.5;
  add(points, white, whiteScore);
  add(points, black, 1 - whiteScore);
  const season = (score: number) => (score === 1 ? 10 : score === 0.5 ? 6 : 2);
  add(seasonPoints, white, season(whiteScore));
  add(seasonPoints, black, season(1 - whiteScore));
  const outcome = (score: number) => (score === 1 ? "won" : score === 0.5 ? "drew" : "lost");
  tally(white, outcome(whiteScore));
  tally(black, outcome(1 - whiteScore));
}

/** "1", "½", "2½": points as the tables write them. */
const formatPoints = (value: number) => {
  const whole = Math.floor(value);
  if (value - whole < 0.5) return String(whole);
  return whole === 0 ? "½" : `${whole}½`;
};

/** A new phone: its own browser, so its own session. */
async function phone(browser: Browser): Promise<Page> {
  const baseURL = test.info().project.use.baseURL;
  const context = await browser.newContext({ ...devices["Pixel 7"], ...(baseURL ? { baseURL } : {}) });
  contexts.push(context);
  return context.newPage();
}

/**
 * A new player signs in by email and sets up their profile: the name on the pairings and an
 * outside rating, which their club rating starts from.
 */
async function newPlayer(page: Page, who: { name: string; rating: number }, index: number, byCode: boolean, welcome?: string): Promise<Person> {
  const address = `rehearsal.${STAMP}.${index}@example.com`;
  if (byCode) await signInByCode(page, address);
  else await signInByLink(page, address);
  await onPath(page, "/me");
  await expect(page.getByRole("heading", { name: "What should we call you?" })).toBeVisible();
  await page.getByLabel("Name").fill(who.name);
  await page.getByLabel("Outside rating").fill(String(who.rating));
  await page.getByLabel("Where it's from").selectOption({ label: "Lichess rapid" });
  // The first save agrees to the rules and terms, and says they are the club's youngest age or older.
  await agreeToTheRulesAndTerms(page);
  await page.getByRole("button", { name: "Save" }).click();
  await expectSignedIn(page, who.name);
  // Then, once, how the night works, and on to the home screen.
  await onPath(page, "/welcome");
  await expect(page.getByRole("heading", { name: "How the meetup works" })).toBeVisible();
  // A late arrival is told the round they play from.
  if (welcome) await expect(page.getByRole("main").getByRole("listitem").first()).toContainText(welcome);
  await page.getByRole("button", { name: "Got it" }).click();
  await onPath(page, "/");
  return { ...who, address, page };
}

/**
 * A board on the home screen's list of the round's boards. While the player's own game is on the
 * list is folded behind "All N boards", so it is opened first, as a player would.
 */
async function boardOnList(page: Page, round: number, board: number) {
  const shut = page.locator("details.all-boards:not([open]) > summary");
  if ((await shut.count()) > 0) await shut.click();
  return page.getByRole("region", { name: `Round ${round}`, exact: true }).getByRole("listitem").nth(board - 1);
}

/** The player's own game, at the top of the home screen. */
const card = (page: Page) => page.getByRole("status", { name: "Your game" });

interface Board {
  board: number;
  white: Person;
  black: Person;
}

/**
 * Reads each player's own card for the round: their board, their colour and who they play. Every
 * player has to be on exactly one board, with an opponent who sees the same board the other way.
 */
async function readBoards(round: number, playing: Person[], rounds = ROUNDS): Promise<Board[]> {
  const seen = new Map<number, { white?: Person; black?: Person }>();
  for (const person of playing) {
    await person.page.goto("/");
    const mine = card(person.page);
    // The line above the card says which round is in play.
    await expect(person.page.locator(".tonight-round")).toHaveText(`Round ${round} of ${rounds}`);
    const { board, colour, opponent } = await readCard(mine);
    const entry = seen.get(board) ?? {};
    const side = colour === "White" ? "white" : "black";
    expect(entry[side], `two players on board ${board} with ${colour}`).toBeUndefined();
    entry[side] = person;
    seen.set(board, entry);
    // The opponent is someone in the room, and plays the other colour on the same board (checked
    // once both are read).
    expect(playing.map((other) => other.name)).toContain(opponent);
  }
  const boards = [...seen.entries()]
    .sort(([a], [b]) => a - b)
    .map(([board, { white, black }]) => {
      expect(white && black, `board ${board} has two players`).toBeTruthy();
      return { board, white: white!, black: black! };
    });
  for (const { board, white, black } of boards) {
    await expect(card(white.page).locator(".your-board")).toHaveText(String(board));
    await expect(card(white.page)).toContainText(`You have White.`);
    await expect(card(white.page)).toContainText(`Black: ${black.name}`);
    await expect(card(black.page)).toContainText(`You have Black.`);
    await expect(card(black.page)).toContainText(`White: ${white.name}`);
  }
  expect(boards.map((b) => b.board)).toEqual(boards.map((_, index) => index + 1));
  return boards;
}

type Say = "I won" | "Draw" | "I lost";
const QUESTION: Record<Say, (opponent: string) => string> = {
  "I won": (opponent) => `Report that you beat ${opponent}?`,
  Draw: (opponent) => `Report a draw with ${opponent}?`,
  "I lost": (opponent) => `Report that ${opponent} won?`,
};
/** What the reporter is told the result is, from their side: it counts at once. */
const YOU_REPORTED: Record<Say, (opponent: string) => string> = {
  "I won": (opponent) => `You beat ${opponent}.`,
  Draw: (opponent) => `You drew with ${opponent}.`,
  "I lost": (opponent) => `${opponent} won this one.`,
};
/** What the reporter's opponent is told the result is, from their side of the board. */
const THEY_SAY: Record<Say, (reporter: string, reporterHas: "White" | "Black") => string> = {
  "I won": (reporter) => `${reporter} won this one.`,
  Draw: (reporter) => `You drew with ${reporter}.`,
  "I lost": (reporter) => `You beat ${reporter}.`,
};
/** What a player is asked once they tap "That's wrong". */
const WHAT_WAS_IT = "What was the result, then? It counts as it is until an organizer looks.";

/** A player reports their game from the card: the button, the question, "Report it". It counts at once. */
async function report(person: Person, opponent: Person, say: Say) {
  const page = person.page;
  await page.goto("/");
  await expect(page.getByRole("group", { name: /^when it ends$/i })).toBeVisible();
  await page.getByRole("button", { name: say, exact: true }).click();
  await expect(page.getByText(QUESTION[say](opponent.name))).toBeVisible();
  await expect(page.getByText("It counts straight away. If it's wrong, either of you can say so until the meetup closes.")).toBeVisible();
  await page.getByRole("button", { name: "Report it" }).click();
  await expect(card(page)).toContainText(YOU_REPORTED[say](opponent.name));
  await expect(card(page)).not.toContainText("It stands");
}

/**
 * The opponent sees the report on their own phone as the result, with a quiet way to say it's
 * wrong. There is nothing to confirm, so they leave it.
 */
async function letStand(person: Person, reporter: Person, said: Say, reporterHas: "White" | "Black") {
  const page = person.page;
  await page.goto("/");
  await expect(card(page)).toContainText(THEY_SAY[said](reporter.name, reporterHas));
  await expect(page.getByRole("button", { name: "That's wrong", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Yes", exact: true })).toHaveCount(0);
}

/** The words for a final played game on the player's own card. */
function finalLine(me: Person, opponent: Person, myScore: number): string {
  if (myScore === 1) return `You beat ${opponent.name}.`;
  if (myScore === 0) return `${opponent.name} won this one.`;
  return `You drew with ${opponent.name}.`;
}

/**
 * Both players look at a final, played game: how it went, and how their rating moved. The move is
 * kept, to check against the profile at the end. A win moves a rating up and a loss down.
 */
async function seeFinal(round: number, board: Board, result: "1-0" | "0-1" | "1/2-1/2") {
  const whiteScore = result === "1-0" ? 1 : result === "0-1" ? 0 : 0.5;
  for (const [me, opponent, score] of [
    [board.white, board.black, whiteScore],
    [board.black, board.white, 1 - whiteScore],
  ] as const) {
    await me.page.goto("/");
    const mine = card(me.page);
    await expect(mine).toContainText(finalLine(me, opponent, score));
    await expect(mine).toContainText(/Your rating (went up \d+|went down \d+|didn't move)\./);
    const text = await mine.innerText();
    const moved = /Your rating (?:went (up|down) (\d+)|didn't move)\./.exec(text)!;
    const change = moved[1] === undefined ? 0 : (moved[1] === "up" ? 1 : -1) * Number(moved[2]);
    keep(me, round, opponent, score, change);
  }
}

/** Keeps a rating change, to check against the profile at the end. A win moves a rating up and a loss down. */
function keep(me: Person, round: number, opponent: Person, score: number, change: number) {
  if (score === 1) expect(change, `${me.name} won and went up`).toBeGreaterThan(0);
  if (score === 0) expect(change, `${me.name} lost and went down`).toBeLessThan(0);
  const games = rated.get(me.name) ?? [];
  games.push({ round, opponent: opponent.name, outcome: score === 1 ? "Won" : score === 0 ? "Lost" : "Drew", change });
  rated.set(me.name, games);
}

/**
 * Both players look at a game that became final after its round was over (pairing the next round
 * or closing the night settled it), on their profile, which lists every rated game with how it
 * moved their rating: the card by then shows the next round, or the closed night.
 */
async function seeOnProfile(round: number, board: Board, result: "1-0" | "0-1" | "1/2-1/2") {
  const whiteScore = result === "1-0" ? 1 : result === "0-1" ? 0 : 0.5;
  for (const [me, opponent, score] of [
    [board.white, board.black, whiteScore],
    [board.black, board.white, 1 - whiteScore],
  ] as const) {
    // The games are on a page of their own, which a phone's profile leads to.
    await me.page.goto("/me/games");
    const outcome = score === 1 ? "Won" : score === 0 ? "Lost" : "Drew";
    const game = me.page
      .getByRole("region", { name: "Your games" })
      .getByRole("region", { name: NIGHT })
      .getByRole("listitem")
      .filter({ hasText: `Round ${round}${opponent.name}${outcome}` });
    await expect(game).toHaveCount(1);
    const moved = /(?:Won|Lost|Drew)([+−]?)(\d+)$/.exec((await game.textContent()) ?? "");
    expect(moved, `${me.name}'s round ${round} game on the profile`).not.toBeNull();
    keep(me, round, opponent, score, (moved![1] === "−" ? -1 : 1) * Number(moved![2]));
  }
}

/**
 * The night's table on a player's home screen, or the final table once it is closed. Loads the
 * screen first, so the table is what the database says now, not what the screen had.
 */
async function seeStandings(person: Person, title: string, closed: boolean) {
  await person.page.goto("/");
  const table = person.page.getByRole("region", { name: title });
  await expect(table).toBeVisible();
  const everyone = [...points.keys()];
  await expect(table.getByRole("row")).toHaveCount(everyone.length + 1);
  for (const name of everyone) {
    // By the name cell: a row's other cells can name the players it met.
    const row = table.getByRole("row").filter({ has: person.page.locator(".standing-name", { hasText: name }) });
    await expect(row).toHaveCount(1);
    await expect(row.locator("td.night-points"), `${name}'s points on ${person.name}'s ${title}`).toHaveText(formatPoints(points.get(name)!));
    if (closed) await expect(row.locator("td.night-season"), `${name}'s season points`).toHaveText(String(seasonPoints.get(name)!));
  }
  await expect(table.getByRole("row").filter({ hasText: `${person.name}` }).filter({ hasText: "(you)" })).toHaveCount(1);
}

/** The organizer looks again at the night's page. */
async function organizerLooks() {
  await organizer.goto(nightPath);
  await expect(organizer.getByRole("heading", { name: NIGHT })).toBeVisible();
}

const resultsOf = (round: number) => organizer.getByRole("region", { name: `Results, round ${round}` });
/** What the results board says needs the organizer. A row may carry a status of its own for a moment: what a tap just set, with "Undo". */
const needsOf = (round: number) => resultsOf(round).getByRole("status").first();
const gameRow = (round: number, board: number) =>
  resultsOf(round).locator("li.game-row").filter({ has: organizer.getByText(`Board ${board}`, { exact: true }) });

/** Round 1's four boards, one for each way a result comes in. */
function fourBoards(boards: Board[]): [Board, Board, Board, Board] {
  const [a, b, c, d] = boards;
  if (!a || !b || !c || !d) throw new Error(`Round 1 has ${boards.length} boards, not 4`);
  return [a, b, c, d];
}

let round1: Board[] = [];
let round2: Board[] = [];
let round3: Board[] = [];
let leaver: Person;

test.beforeAll(async ({ browser }) => {
  organizer = await phone(browser);
  players = [];
  for (const who of ROOM) players.push({ ...who, address: "", page: await phone(browser) });
  late = { ...LATE, address: "", page: await phone(browser) };
});

test.afterAll(async () => {
  await Promise.all(contexts.map((context) => context.close()));
});

test("everyone signs in by email and sets up a profile", async () => {
  test.setTimeout(180_000);
  await signInByLink(organizer, ORGANIZER.address);
  await onPath(organizer, "/");
  await expectDestination(organizer, "Organize");
  // Half by the link, half by the code, which is what a player whose mail app opens links in
  // its own browser does.
  players = await Promise.all(players.map((person, index) => newPlayer(person.page, person, index, index % 2 === 1)));
  for (const person of players) await expectDestination(person.page, "Organize", false);
});

test("the organizer makes a season", async () => {
  await organizer.goto("/organize");
  // The seasons are folded at the foot of the list.
  const seasons = organizer.locator("summary", { hasText: /^Seasons · / });
  await seasons.click();
  await organizer.getByRole("link", { name: "New season" }).click();
  await expect(organizer.getByRole("heading", { name: "New season" })).toBeVisible();
  await organizer.getByLabel("Name").fill(SEASON);
  await organizer.getByLabel("First day").fill(clubToday());
  await organizer.getByLabel("Last day").fill(plusDays(clubToday(), 90));
  await organizer.getByRole("button", { name: "Save" }).click();
  await onPath(organizer, "/organize");
  await seasons.click();
  await expect(organizer.getByRole("link", { name: new RegExp(SEASON) })).toBeVisible();
});

// The one code the club prints for the door: it opens the front door, and prints on one page.
test("the organizer finds the door code, which scans to the front door and prints alone", async () => {
  await organizer.goto("/organize");
  await organizer.getByRole("link", { name: "Print the door code" }).click();
  await onPath(organizer, "/organize/door");
  await expect(organizer.getByRole("heading", { level: 1, name: "The door code" })).toBeVisible();
  const opens = await scanDoorCode(organizer);
  expect(opens).toBe(doorAddress());
  expect(new URL(opens!).pathname).toBe("/");

  // Printed, it is the sheet alone: no header, no explanation, no button, on one page.
  await organizer.emulateMedia({ media: "print" });
  await expect(organizer.getByRole("banner")).toBeHidden();
  await expect(organizer.getByRole("button", { name: "Print it" })).toBeHidden();
  await expect(organizer.getByRole("heading", { name: "Scan to check in." })).toBeVisible();
  const pdf = await organizer.pdf({ format: "Letter", path: test.info().outputPath("door-sheet.pdf") });
  expect(pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g)).toHaveLength(1);
  await organizer.emulateMedia({ media: null });
});

test("the organizer makes a night, and players see it once it is open", async () => {
  await organizer.goto("/organize");
  await organizer.getByRole("link", { name: "New meetup" }).click();
  await expect(organizer.getByRole("heading", { name: "New meetup" })).toBeVisible();
  await expect(organizer.getByText("Swiss, about 2 hours. Players see it once you open it.")).toBeVisible();
  // On a small phone, tabbing to the check-in times brings each clear of the Save bar at the foot of
  // the screen: they were left behind it.
  const phoneSize = organizer.viewportSize();
  await organizer.setViewportSize({ width: 320, height: 568 });
  await organizer.getByLabel("Starts", { exact: true }).focus();
  for (const id of ["night-checkinOpens", "night-checkinCloses"]) {
    for (let step = 0; step < 12 && (await organizer.evaluate(() => document.activeElement?.id)) !== id; step++) await organizer.keyboard.press("Tab");
    const clear = await organizer.evaluate(() => {
      const field = document.activeElement!.getBoundingClientRect();
      return { id: document.activeElement!.id, top: field.top, below: document.querySelector(".form-foot")!.getBoundingClientRect().top - field.bottom };
    });
    expect(clear.id).toBe(id);
    expect(clear.top, `${id} is on the screen`).toBeGreaterThanOrEqual(0);
    expect(clear.below, `${id} is clear of the Save bar`).toBeGreaterThanOrEqual(0);
  }
  if (phoneSize) await organizer.setViewportSize(phoneSize);
  await organizer.getByLabel("Minutes", { exact: true }).fill("15");
  await organizer.getByLabel("+ sec").fill("10");
  await expect(organizer.getByText("Swiss, about 4 hours. Players see it once you open it.")).toBeVisible();
  await organizer.getByLabel("Name").fill(NIGHT);
  await organizer.getByLabel("Season").selectOption({ label: SEASON });
  await organizer.getByLabel("Date").fill(clubToday());
  // Started some hours ago, so it is the open night that started first and the home screen shows
  // it, and check-in is open for the whole day. A run that crosses midnight in Rookwood would
  // see check-in close.
  await organizer.getByLabel("Starts", { exact: true }).fill(clubStart());
  await organizer.getByLabel("Check-in opens").fill("00:00");
  await organizer.getByLabel("Check-in closes").fill("23:59");
  await organizer.getByLabel("Venue", { exact: true }).fill("The back room");
  await organizer.getByLabel("Rounds").fill(String(ROUNDS));
  await expect(organizer.getByText("Swiss, about 2 hours 30 minutes. Players see it once you open it.")).toBeVisible();
  await organizer.getByLabel("Minutes", { exact: true }).fill("10");
  await organizer.getByLabel("+ sec").fill("0");
  await expect(organizer.getByText("Swiss, about 1 hour 15 minutes. Players see it once you open it.")).toBeVisible();
  // Paired by hand: by default the next round is paired with the last result of the one before,
  // and the rehearsal reads each round in between and pairs it itself. The small
  // room's night and the night in sections pair by themselves.
  await expect(organizer.getByText("As soon as a round's last result is in, the next one is paired. You can hold it and pair it yourself.")).toBeVisible();
  await organizer.getByLabel("Start the next round by itself").uncheck();
  await expect(organizer.getByText("You pair each round yourself.")).toBeVisible();
  await organizer.getByRole("button", { name: "Save as draft" }).click();

  await expect(organizer.getByRole("heading", { name: NIGHT })).toBeVisible();
  nightPath = new URL(organizer.url()).pathname;
  expect(nightPath).toMatch(/^\/organize\/nights\/[0-9a-f-]{36}$/);
  await expect(organizer.getByRole("status").filter({ hasText: "A draft. Players can't see it until you open it." })).toBeVisible();

  // A draft is not on anyone's home screen, and nor is an earlier run's night.
  await players[0]!.page.goto("/");
  await expect(players[0]!.page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(
    players[0]!.page.getByRole("heading", { name: /^Rehearsal night / }),
    "An earlier rehearsal's meetup is on the home screen. Run `supabase db reset` and try again.",
  ).toHaveCount(0);

  await organizer.getByRole("button", { name: "Open it" }).click();
  // The keyboard goes to the line that says so, not the top of the page.
  await expect(organizer.getByRole("status").filter({ hasText: "Open. Players see it on the Meetup screen." })).toBeFocused();
  await expect(organizer.getByRole("region", { name: "Rounds" })).toContainText("Nobody is checked in yet. Pairing needs at least 2.");
});

test("players see the night on Tonight and check in", async () => {
  // The first player's phone says it is Safari on an iPhone, to be offered the home-screen steps.
  await players[0]!.page.addInitScript((agent) => Object.defineProperty(navigator, "userAgent", { get: () => agent }), IPHONE_SAFARI);
  for (const [index, person] of players.entries()) {
    const page = person.page;
    await page.goto("/");
    await expect(page.getByRole("heading", { name: NIGHT })).toBeVisible();
    // Never at the door: nothing is offered before checking in.
    await expect(page.getByRole("region", { name: "Put it on your home screen" })).toHaveCount(0);
    // The venue has a labelled line of its own.
    await expect(page.locator(".tonight > .night-facts dd", { hasText: "The back room" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Check-in is open until 11:59 PM. Tap when you're in the room." })).toBeVisible();
    await page.getByRole("button", { name: "Check in", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "You're checked in. Pairings will show up here when round 1 starts." })).toBeVisible();
    // Who is here is a tray on a phone: opened, read, and put away.
    const here = await whosComing(page, "Here");
    await expect(here.getByRole("heading")).toHaveText(`Here · ${index + 1}`);
    // The club rating starts from the outside rating given on the profile.
    await expect(here.getByRole("listitem").filter({ hasText: "(you)" })).toHaveText(`${person.name} (${person.rating}) (you)`);
    await closeWhosComing(page);
    startRating.set(person.name, person.rating);
    const offer = page.getByRole("region", { name: "Put it on your home screen" });
    if (index === 0) {
      // After checking in, the two steps. A no is kept: the offer does not come back.
      await expect(offer.getByRole("listitem")).toHaveText(["Tap Share", "Tap Add to Home Screen"]);
      await offer.getByRole("button", { name: "No thanks" }).click();
      await page.reload();
      await expect(page.getByRole("status").filter({ hasText: "You're checked in." })).toBeVisible();
    }
    // Chrome in a test browser never says the app can be installed, so the others get nothing.
    await expect(offer).toHaveCount(0);
  }
  // Everyone sees the whole room.
  await players[0]!.page.reload();
  await expect((await whosComing(players[0]!.page, "Here")).getByRole("listitem")).toHaveCount(ROOM.length);
  await closeWhosComing(players[0]!.page);

  await organizerLooks();
  await expect(organizer.getByRole("heading", { name: `Here · ${ROOM.length}` })).toBeVisible();
  await expect(organizer.getByRole("region", { name: "Rounds" })).toContainText(`${ROOM.length} checked in.`);
  for (const person of players) {
    await expect(organizer.getByRole("region", { name: `Here · ${ROOM.length}` }).getByText(`${person.name} (${person.rating})`)).toBeVisible();
  }
});

// An organizer fixes a player's name at the table, from the check-in list, in the app's sheet. It is
// held to a player's own rules (another member's name is refused, whatever the capitals), shows on the
// player's own phone, and goes in the audit log. It is put back, so the night has the names it had.
test("the organizer fixes a player's name from the check-in list", async () => {
  const hugo = players.find((person) => person.name === "Hugo Brandt")!;
  const renamed = "Hugo Brandt-Ruiz";
  await organizerLooks();
  const here = organizer.getByRole("region", { name: `Here · ${ROOM.length}` });
  const sheet = organizer.getByRole("alertdialog");
  const renameTo = async (from: string, to: string) => {
    await here.getByRole("button", { name: `${from} (${hugo.rating}), change the name` }).click();
    await expect(sheet).toHaveAccessibleName(`Change ${from}'s name?`);
    await expect(sheet.getByLabel("Name")).toHaveValue(from);
    await sheet.getByLabel("Name").fill(to);
    await sheet.getByRole("button", { name: "Save the name" }).click();
  };
  await renameTo(hugo.name, "ada QUILL");
  await expect(sheet.getByText("Someone else here already goes by that name. Add a last initial, so the pairings can tell them apart.")).toBeVisible();
  await sheet.getByRole("button", { name: "Not now" }).click();
  await expect(sheet).toBeHidden();
  await renameTo(hugo.name, renamed);
  await expect(sheet).toBeHidden();
  await expect(here.getByRole("button", { name: `${renamed} (${hugo.rating}), change the name` })).toBeVisible();

  // On his own phone, the next look has it.
  await hugo.page.reload();
  await expect((await whosComing(hugo.page, "Here")).getByRole("listitem").filter({ hasText: "(you)" })).toHaveText(
    `${renamed} (${hugo.rating}) (you)`,
  );
  await closeWhosComing(hugo.page);

  // The audit log says who changed it, from what, to what, read as an organizer reads it.
  const logged = await organizer.evaluate(
    async ({ url, key, player }) => {
      const stored = Object.keys(localStorage).find((name) => /^sb-.*-auth-token$/.test(name));
      const session = JSON.parse(localStorage.getItem(stored ?? "") ?? "{}") as { access_token?: string; user?: { id?: string } };
      const path = `audit_log?table_name=eq.profiles&row_id=eq.${player}&action=eq.UPDATE&select=actor_id,actor_role,was:old_value->>display_name,now:new_value->>display_name&order=id`;
      const response = await fetch(`${url}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${session.access_token ?? ""}` } });
      return { me: session.user?.id, rows: (await response.json()) as { actor_id: string; actor_role: string; was: string; now: string }[] };
    },
    {
      url: process.env.VITE_SUPABASE_URL!,
      key: process.env.VITE_SUPABASE_ANON_KEY!,
      player: await hugo.page.evaluate(() => {
        const stored = Object.keys(localStorage).find((name) => /^sb-.*-auth-token$/.test(name));
        return (JSON.parse(localStorage.getItem(stored ?? "") ?? "{}") as { user?: { id?: string } }).user?.id ?? "";
      }),
    },
  );
  expect(logged.rows).toEqual([{ actor_id: logged.me, actor_role: "organizer", was: hugo.name, now: renamed }]);

  // Back, so the rest of the night has the names it had.
  await renameTo(renamed, hugo.name);
  await expect(sheet).toBeHidden();
  await expect(here.getByRole("button", { name: `${hugo.name} (${hugo.rating}), change the name` })).toBeVisible();
});

test("the organizer pairs round 1 and every player sees their board", async () => {
  await organizerLooks();
  // The check-in list leads, so "Pair round 1" is far down the page: a line at the top goes to it,
  // with the keyboard.
  await expect(organizer.locator(".pair-ready")).toHaveText(`${ROOM.length} checked in. Round 1 can be paired. Go to pairing`);
  await organizer.getByRole("link", { name: "Go to pairing" }).click();
  const pair = organizer.getByRole("button", { name: "Pair round 1" });
  await expect(pair).toBeFocused();
  await expect(pair).toBeInViewport({ ratio: 1 });
  await pair.press("Enter");
  // The keyboard goes to the round's results, which the page now leads with.
  await expect(resultsOf(1).getByRole("heading", { name: "Results, round 1" })).toBeFocused();
  await expect(organizer.getByRole("heading", { name: "Round 1, all boards" })).toBeVisible();
  await expect(needsOf(1)).toHaveText(`Needs you: ${ROOM.length / 2} with no result yet (every board).`);
  for (const person of players) points.set(person.name, 0);

  round1 = await readBoards(1, players);
  expect(round1).toHaveLength(ROOM.length / 2);
  // Every player sees every board of the round, folded behind one row while their own game is on.
  await players[0]!.page.getByText(`All ${round1.length} boards`, { exact: true }).click();
  const boards = players[0]!.page.getByRole("region", { name: "Round 1", exact: true });
  await expect(boards.getByRole("listitem")).toHaveCount(round1.length);
  // Nobody has a result yet, so in place of a table of everyone on nothing there is one line.
  const standings = players[0]!.page.getByRole("region", { name: "Standings so far" });
  await expect(standings).toHaveText("The table starts when the first result is in.");
  await expect(standings.getByRole("table")).toHaveCount(0);
});

// The big screen, for a TV at the front of the room: the round as the database has it, read
// the way the night's page reads it, with none of the app's header. On paper, none of its controls.
test("the organizer puts round 1 on the big screen", async () => {
  await organizerLooks();
  await organizer.getByRole("link", { name: "Put it on the big screen" }).click();
  await onPath(organizer, `${nightPath.replace("/organize", "")}/big-screen`);
  await expect(organizer.getByRole("heading", { level: 1, name: NIGHT })).toBeVisible();
  await expect(organizer.getByText(`Round 1 of ${ROUNDS}`)).toBeVisible();
  await expect(organizer.getByText(`0 of ${round1.length} boards finished`)).toBeVisible();
  await expect(organizer.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  // Every board, each with the two players the phones were given, by name alone.
  const rows = organizer.getByRole("table", { name: "Round 1 pairings" }).getByRole("row");
  await expect(rows).toHaveCount(round1.length + 1);
  for (const board of round1) {
    await expect(rows.nth(board.board)).toHaveText(`${board.board}${board.white.name}${board.black.name}Still playing`);
  }
  // The table beside the boards lists the whole room from the start; the phones wait for a result.
  await expect(organizer.getByRole("region", { name: "Standings so far" }).getByRole("listitem")).toHaveCount(ROOM.length);

  await organizer.emulateMedia({ media: "print" });
  await expect(organizer.getByRole("navigation", { name: "Big screen" })).toBeHidden();
  await expect(rows).toHaveCount(round1.length + 1);
  await organizer.emulateMedia({ media: null });

  await organizer.getByRole("link", { name: "Back to the app" }).click();
  await onPath(organizer, nightPath);
});

test("round 1: players report, leave a result to stand, dispute and claim from their phones", async () => {
  const [stands, disputed, claimed] = fourBoards(round1);

  // A result the opponent leaves alone: it counts the moment it is reported.
  // The opponent has the app open while White reports. Their screen hears the night's channel and
  // shows the report by itself, well inside the twenty seconds polling would take.
  await stands.black.page.goto("/");
  await expect(stands.black.page.getByRole("group", { name: /^when it ends$/i })).toBeVisible();
  await expect(stands.black.page.getByText("Live", { exact: true })).toBeVisible();
  await report(stands.white, stands.black, "I won");
  await baseExpect(card(stands.black.page)).toContainText(THEY_SAY["I won"](stands.white.name, "White"), { timeout: 5_000 });
  await letStand(stands.black, stands.white, "I won", "White");
  scored(stands.white.name, stands.black.name, "1-0");
  // On the boards list it is final at once: no "waiting" tag.
  await expect(await boardOnList(stands.black.page, 1, stands.board)).toContainText("1-0");
  await expect(await boardOnList(stands.black.page, 1, stands.board)).not.toContainText("waiting");

  // A disputed result: White says draw, Black says Black won.
  await report(disputed.white, disputed.black, "Draw");
  await disputed.black.page.goto("/");
  await expect(card(disputed.black.page)).toContainText(THEY_SAY.Draw(disputed.white.name, "White"));
  await disputed.black.page.getByRole("button", { name: "That's wrong", exact: true }).click();
  await expect(disputed.black.page.getByText(WHAT_WAS_IT)).toBeVisible();
  await disputed.black.page.getByRole("button", { name: "I won", exact: true }).click();
  await expect(card(disputed.black.page)).toContainText("You said that's wrong. It counts as it is until an organizer looks.");
  await disputed.white.page.goto("/");
  await expect(card(disputed.white.page)).toContainText(
    `${disputed.black.name} says that's wrong. It counts as it is until an organizer looks.`,
  );

  // A no-show claim: White says Black isn't at the board. Not in the five minutes after pairing,
  // when the players take their break: the card says from when, and once the
  // database's clock has moved on, the button is there.
  const page = claimed.white.page;
  await page.goto("/");
  await expect(page.getByText(new RegExp(`^You can say ${claimed.black.name} isn't here from \\d{1,2}:\\d{2}`))).toBeVisible();
  await expect(page.getByRole("button", { name: "My opponent isn't here" })).toHaveCount(0);
  await pairedAWhileAgo(nightPath.split("/").at(-1)!);
  await page.reload();
  await page.getByRole("button", { name: "My opponent isn't here" }).click();
  await expect(page.getByText(`Say ${claimed.black.name} isn't here?`)).toBeVisible();
  await page.getByRole("button", { name: "Yes, say so" }).click();
  await expect(card(page)).toContainText(`You said ${claimed.black.name} isn't here. Find an organizer so they can check.`);
  await claimed.black.page.goto("/");
  await expect(card(claimed.black.page)).toContainText(`${claimed.white.name} says you aren't here. Find an organizer to sort it out.`);
});

test("round 1: the organizer settles the dispute and the claim, and enters the table with no phone", async () => {
  const [stands, disputed, claimed, noPhone] = fourBoards(round1);
  await organizerLooks();
  await expect(needsOf(1)).toHaveText(
    `Needs you: 1 disputed (board ${disputed.board}), 1 no-show claim (board ${claimed.board}), 1 with no result yet (board ${noPhone.board}).`,
  );
  // The rows stay in board order, whatever state each is in.
  await expect(resultsOf(1).locator("li.game-row .label:first-child")).toHaveText(round1.map((game) => `Board ${game.board}`));
  // The result left to stand needs nothing from the organizer: it is final.
  await expect(gameRow(1, stands.board)).toContainText(`Final: ${stands.white.name} won (1-0).`);
  await expect(gameRow(1, disputed.board)).toContainText(
    `${disputed.white.name} reported ½-½. ${disputed.black.name} says: ${disputed.black.name} won (0-1). It counts as it is until you settle it.`,
  );
  await expect(gameRow(1, claimed.board)).toContainText(`${claimed.white.name} says ${claimed.black.name} isn't here.`);
  await expect(gameRow(1, noPhone.board)).toContainText("No result yet.");
  // Round 2 can't be paired yet, and the organizer is told why, board by board.
  const rounds = organizer.getByRole("region", { name: "Rounds" });
  await expect(rounds.getByRole("button", { name: "Pair round 2" })).toHaveCount(0);
  await expect(rounds).toContainText(`Board ${noPhone.board} has no result yet.`);
  // A dispute holds up only closing the night: its result counts.
  await expect(rounds).not.toContainText(`Board ${disputed.board} has a disputed result.`);
  await expect(rounds).toContainText(`Board ${claimed.board} has a no-show claim to settle.`);

  // The choices name the players by first name: nobody has to remember which of them is White.
  const first = (name: string) => name.split(" ")[0]!;
  await gameRow(1, disputed.board).getByRole("button", { name: "Change it" }).click();
  await gameRow(1, disputed.board).getByRole("button", { name: `${first(disputed.black.name)} won 0-1` }).click();
  await expect(gameRow(1, disputed.board)).toContainText(`Final: ${disputed.black.name} won (0-1).`);
  scored(disputed.white.name, disputed.black.name, "0-1");

  await gameRow(1, claimed.board).getByRole("button", { name: `Uphold: ${claimed.white.name} wins by forfeit` }).click();
  await expect(gameRow(1, claimed.board)).toContainText(`Final: ${claimed.white.name} wins by forfeit: ${claimed.black.name} did not play.`);
  scored(claimed.white.name, claimed.black.name, "+/-");
  // A no-show is an absence, not a forfeit: it moves neither rating, and their history lists
  // it as a bye for the one who was there and a round the other was not there for.
  forfeits.set(claimed.white.name, [{ round: 1, opponent: claimed.black.name, outcome: "Bye: the opponent didn't come" }]);
  forfeits.set(claimed.black.name, [{ round: 1, opponent: claimed.white.name, outcome: "Not there" }]);
  // Upholding it checked the absent player out, so they would not be paired again. The
  // rehearsal keeps them in the night: the organizer checks them back in, from the Left list.
  await openMore(organizer);
  await organizer.getByRole("button", { name: `Back in: ${claimed.black.name}` }).click();
  await expect(organizer.getByRole("status").filter({ hasText: `${claimed.black.name} checked in.` })).toBeVisible();

  await gameRow(1, noPhone.board).getByRole("button", { name: `${first(noPhone.white.name)} won 1-0` }).click();
  await expect(gameRow(1, noPhone.board)).toContainText(`Final: ${noPhone.white.name} won (1-0).`);
  scored(noPhone.white.name, noPhone.black.name, "1-0");

  await expect(needsOf(1)).toHaveText("Every game has a result.");
  await expect(organizer.getByRole("button", { name: "Pair round 2" })).toBeVisible();
});

test("round 1: the players see how their games went and how their ratings moved", async () => {
  const [, disputed, claimed, noPhone] = fourBoards(round1);
  await seeFinal(1, disputed, "0-1");
  await seeFinal(1, noPhone, "1-0");

  // A forfeit moves nobody's rating, and the card says nothing about one.
  await claimed.white.page.goto("/");
  await expect(card(claimed.white.page)).toContainText(`${claimed.black.name} didn't come, so this round is your bye, and a point.`);
  await expect(card(claimed.white.page)).not.toContainText("Your rating");
  await claimed.black.page.goto("/");
  await expect(card(claimed.black.page)).toContainText("You weren't here for this game, so it counts as a round you missed.");
  await expect(card(claimed.black.page)).not.toContainText("Your rating");

  for (const person of players) {
    await person.page.goto("/");
    await expect(person.page.locator(".tonight-round")).toHaveText(`Round 1 of ${ROUNDS}`);
    await expect(card(person.page)).toContainText(/You had (White|Black)\./);
    // Every result counts, the one left to stand too: what comes next is the next round.
    await expect(card(person.page)).toContainText("Round 2 shows up here when it's paired.");
  }
  for (const person of players) await seeStandings(person, "Standings so far", false);
});

test("round 2 is paired, with no played game repeated", async () => {
  await organizerLooks();
  await organizer.getByRole("button", { name: "Pair round 2" }).click();
  await expect(organizer.getByRole("heading", { name: "Round 2, all boards" })).toBeVisible();
  round2 = await readBoards(2, players);
  expect(round2).toHaveLength(ROOM.length / 2);
  // A forfeit may be paired again; a game that was played may not.
  const played = round1.filter((board) => board !== round1[2]).map((board) => [board.white.name, board.black.name].sort().join(" v "));
  for (const board of round2) expect(played).not.toContain([board.white.name, board.black.name].sort().join(" v "));
  // Round 1 is folded away under the boards on the players' screens.
  await expect(players[0]!.page.getByRole("group").filter({ hasText: "Round 1" })).toHaveCount(1);

  // Round 1's reported result counted the moment it was reported, in both
  // players' ratings, which their profiles list.
  await seeOnProfile(1, round1[0]!, "1-0");
});

test("a late arrival signs in and checks in during round 2, and sits it out", async () => {
  late = await newPlayer(late.page, late, ROOM.length, false, "Round 2 has been paired, so once you check in you play from round 3.");
  const page = late.page;
  await page.goto("/");
  await expect(page.getByRole("heading", { name: NIGHT })).toBeVisible();
  await page.getByRole("button", { name: "Check in", exact: true }).click();
  await expect(card(page)).toContainText(
    "You're not in this round: it was paired before you checked in. You'll be on a board in the next one.",
  );
  startRating.set(late.name, late.rating);
  points.set(late.name, 0);

  await organizerLooks();
  await openMore(organizer);
  await expect(organizer.getByRole("heading", { name: `Here · ${ROOM.length + 1}` })).toBeVisible();
  // Odd, but round 2 is still being played, so nobody is named for the bye yet.
  const rounds = organizer.getByRole("region", { name: "Rounds" });
  await expect(rounds).toContainText(`${ROOM.length + 1} checked in.`);
  await expect(rounds).not.toContainText("sits out with the bye");
});

test("round 2 is played out on the phones, and its results count as they are reported", async () => {
  // Board 1 a draw; on the others White wins. Each reported by White and left to stand by Black.
  const results = round2.map((_, index) => (index === 0 ? "1/2-1/2" : "1-0"));
  for (const [index, board] of round2.entries()) {
    const say: Say = index === 0 ? "Draw" : "I won";
    await report(board.white, board.black, say);
    await letStand(board.black, board.white, say, "White");
    scored(board.white.name, board.black.name, results[index]!);
  }
  // Nothing waits: the boards list has no "waiting" tag.
  for (const board of round2) await expect(await boardOnList(late.page, 2, board.board)).not.toContainText("waiting");
  for (const [index, board] of round2.entries()) await seeFinal(2, board, results[index]!);
  await organizerLooks();
  await expect(needsOf(2)).toHaveText("Every game has a result.");
  for (const person of players) await seeStandings(person, "Standings so far", false);
  await seeStandings(late, "Standings so far", false);
});

test("a player leaves after round 2", async () => {
  leaver = round2[1]!.white;
  const page = leaver.page;
  await page.goto("/");
  await page.getByRole("button", { name: "I'm leaving" }).click();
  await expect(page.getByText("Leave after round 2? You won't be paired again, and your games count.")).toBeVisible();
  await page.getByRole("button", { name: "Yes, I'm leaving" }).click();
  await expect(page.getByText('You left after round 2. Your games count. Back? Tap "I\'m back in" and you\'re paired from the next round.')).toBeVisible();
  // The way back is theirs to tap while the night is open; the rehearsal keeps them gone.
  await expect(page.getByRole("button", { name: "I'm back in" })).toBeVisible();

  await organizerLooks();
  await openMore(organizer);
  await expect(organizer.getByRole("heading", { name: `Here · ${ROOM.length}` })).toBeVisible();
  await expect(organizer.getByRole("heading", { name: "Left · 1" })).toBeVisible();
  // The leaver's row: their name is a button of its own now, and the mark is beside it.
  await expect(organizer.getByRole("listitem").filter({ hasText: `${leaver.name} (` }).filter({ hasText: "left after round 2" })).toBeVisible();
  await expect(organizer.getByRole("region", { name: "Rounds" })).toContainText(`${ROOM.length} checked in.`);
});

test("round 3 is paired without the leaver and with the late arrival", async () => {
  await organizerLooks();
  await organizer.getByRole("button", { name: "Pair round 3" }).click();
  await expect(organizer.getByRole("heading", { name: "Round 3, all boards" })).toBeVisible();
  const playing = [...players.filter((person) => person !== leaver), late];
  round3 = await readBoards(3, playing);
  expect(round3).toHaveLength(playing.length / 2);
  await expect(organizer.getByRole("region", { name: "Round 3", exact: true })).not.toContainText(leaver.name);
  await expect(organizer.getByRole("region", { name: "Round 3", exact: true })).toContainText(late.name);

  // The leaver has no game, and is told they left.
  await leaver.page.goto("/");
  await expect(card(leaver.page)).toHaveCount(0);
  await expect(leaver.page.getByRole("status").filter({ hasText: "You left after round 2." })).toBeVisible();
  await expect(leaver.page.getByRole("region", { name: "Round 3", exact: true })).not.toContainText(leaver.name);
});

test("round 3 is played out on the phones", async () => {
  // Black wins every board, reported by Black and left to stand by White.
  for (const board of round3) {
    await report(board.black, board.white, "I won");
    await letStand(board.white, board.black, "I won", "Black");
    scored(board.white.name, board.black.name, "0-1");
  }
  for (const board of round3) {
    await board.black.page.goto("/");
    await expect(card(board.black.page)).toContainText("That was the last round. The table is final when an organizer closes the meetup.");
  }
  await organizerLooks();
  await expect(needsOf(3)).toHaveText("Every game has a result.");
  // Once the last round is settled, pairing is folded into the row at the foot.
  await openMore(organizer);
  await expect(organizer.getByRole("region", { name: "Rounds" })).toContainText(`All ${ROUNDS} rounds are paired.`);
});

test("the organizer closes the night", async () => {
  await organizerLooks();
  await organizer.getByRole("region", { name: "Close the meetup" }).getByRole("button", { name: "Close the meetup" }).click();
  // It asks in the sheet from the bottom of the screen, named by the question.
  const closing = organizer.getByRole("alertdialog", {
    name: `Close ${NIGHT}? All ${ROUNDS} rounds have been played. A closed meetup can't be reopened in the app.`,
  });
  await expect(closing).toContainText("Closing writes the final table and the season points.");
  await closing.getByRole("button", { name: "Close the meetup" }).click();
  // Once the sheet has gone, the keyboard is on the night's line, not the top of the page.
  await expect(
    organizer.getByRole("status").filter({ hasText: `Closed after all ${ROUNDS} rounds. The final table and the season points are written.` }),
  ).toBeFocused();
  await organizer.getByRole("link", { name: "See the final table" }).click();
  await expect(organizer.getByRole("heading", { name: NIGHT })).toBeVisible();
  await expect(organizer.getByRole("region", { name: "Final table" }).getByRole("row")).toHaveCount(ROOM.length + 2);
  // The same table on the big screen, a link away from the night's own page: everyone in it.
  await organizer.getByRole("link", { name: "Show it on the big screen" }).click();
  await expect(organizer.getByRole("status").filter({ hasText: "This meetup is over. Here is how it finished." })).toBeVisible();
  await expect(organizer.getByRole("region", { name: "Final table" }).getByRole("listitem")).toHaveCount(ROOM.length + 1);

  // Closing settled round 3's reported results: each is counted in both players' ratings.
  for (const board of round3) await seeOnProfile(3, board, "0-1");
});

test("everyone sees the final table and how they finished", async () => {
  const everyone = [...players, late];
  for (const person of everyone) {
    const page = person.page;
    await page.goto("/");
    await expect(page.getByRole("heading", { name: NIGHT })).toBeVisible();
    await seeStandings(person, "Final table", true);
    const row = page.getByRole("region", { name: "Final table" }).getByRole("row").filter({ hasText: "(you)" });
    const place = Number(await row.locator("td.place").innerText());
    const tied = (await page.getByRole("region", { name: "Final table" }).locator("td.place").allInnerTexts()).filter(
      (other) => Number(other) === place,
    ).length;
    const mine = points.get(person.name)!;
    const season = seasonPoints.get(person.name)!;
    const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
    await expect(page.getByRole("status").filter({ hasText: "This meetup is over." })).toHaveText(
      `This meetup is over. You finished ${tied > 1 ? "tied for " : ""}${ordinal(place)} of ${everyone.length}, with ${formatPoints(mine)} ${mine === 1 || mine === 0.5 ? "point" : "points"}, and earned ${season} season ${season === 1 ? "point" : "points"}.`,
    );
  }
});

test("everyone sees the season table", async () => {
  const everyone = [...players, late];
  for (const person of everyone) {
    const page = person.page;
    await page.goto("/season");
    await expect(page.getByRole("heading", { name: SEASON })).toBeVisible();
    const table = page.getByRole("region", { name: "The table" });
    await expect(table.getByRole("row")).toHaveCount(everyone.length + 1);
    for (const other of everyone) {
      const row = table.getByRole("row").filter({ hasText: other.name });
      const games = record.get(other.name) ?? { won: 0, drew: 0, lost: 0 };
      // The shorthand on screen, and the words a screen reader hears.
      await expect(row).toContainText(`1 meetup · ${games.won}W ${games.drew}D ${games.lost}L`);
      await expect(row).toContainText(`${games.won} won, ${games.drew} drawn, ${games.lost} lost`);
      await expect(row.locator("td.season-points"), `${other.name}'s season points`).toHaveText(String(seasonPoints.get(other.name)!));
    }
    await expect(table.getByRole("row").filter({ hasText: `${person.name} (you)` })).toHaveCount(1);
  }
});

test("everyone's rating moved after each game, as their profile shows", async () => {
  const minus = "−";
  // The day the night was made for, on the club's clock.
  const today = clubToday();
  for (const person of [...players, late]) {
    const page = person.page;
    await page.goto("/me");
    const games = rated.get(person.name) ?? [];
    // The rating leads the profile, under the player's name, and its games are under the form.
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(person.name);
    const section = page.getByRole("region", { name: "Club rating" });
    const tonight = games.reduce((sum, game) => sum + game.change, 0);
    const total = tonight + startRating.get(person.name)!;
    await expect(section.locator(".rating-number")).toHaveText(String(total));
    // Beside it, what tonight's games did, read from rating_history with each game's night.
    if (tonight === 0) await expect(section).not.toContainText("today");
    else await expect(section.locator(".rating-tonight")).toHaveText(`${tonight > 0 ? "+" : minus}${Math.abs(tonight)} today`);
    // Under it, the line of it night by night: one night so far, so no line yet, and a
    // sentence that says when there will be one.
    await expect(section.getByRole("img")).toHaveCount(0);
    if (games.length > 0) await expect(section).toContainText("The line starts after your second meetup.");
    // Under the card, their record and their season, as their player card has them: the
    // season a link to its table with their row marked.
    const won = record.get(person.name) ?? { won: 0, drew: 0, lost: 0 };
    if (won.won + won.drew + won.lost > 0) {
      const played = page.getByRole("region", { name: "Record" }).getByRole("row", { name: /^Games/ });
      await expect(played.getByRole("cell").first()).toHaveText(String(won.won + won.drew + won.lost));
    }
    const seasonRow = page.getByRole("region", { name: "Seasons" }).getByRole("link", { name: new RegExp(`^${SEASON} `) });
    await expect(seasonRow).toHaveAccessibleName(new RegExp(`^${SEASON} \\d+(st|nd|rd|th) · \\d+ pts? · 1 meetup$`));
    await expect(seasonRow).toHaveAttribute("href", /\/season\/[^?]+\?player=/);
    // The outside rating can be changed until the first rated game; after it one line says where the
    // club rating started, in place of the fields.
    if (games.length === 0) await expect(page.getByLabel("Outside rating")).toHaveValue(String(startRating.get(person.name)!));
    else {
      await expect(page.getByLabel("Outside rating")).toHaveCount(0);
      await expect(page.locator(".rating-help")).toContainText(`Your club rating started from ${startRating.get(person.name)!} (Lichess rapid).`);
    }
    // The link under the rating goes to every game they had: down the page on a laptop, and
    // on a phone to the games' own page, which is headed with the same words.
    const list = page.getByRole("region", { name: "Your games" });
    await section.getByRole("link", { name: "Your games" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Your games" }).or(list.getByRole("heading", { name: "Your games" })).first()).toBeInViewport();

    // Each rated game with its change, and the forfeit with none, newest first.
    const rows = [
      ...games.map((game) => {
        const change = game.change > 0 ? `+${game.change}` : game.change < 0 ? `${minus}${-game.change}` : "0";
        return { round: game.round, text: `Round ${game.round}${game.opponent}${game.outcome}${change}` };
      }),
      ...(forfeits.get(person.name) ?? []).map((game) => ({ round: game.round, text: `Round ${game.round}${game.opponent}${game.outcome}` })),
    ].sort((a, b) => b.round - a.round);
    const said = `${rows.length} ${rows.length === 1 ? "game" : "games"}.`;
    const night = list.getByRole("region", { name: NIGHT });
    const seeTheNight = async () => {
      await expect(list.getByRole("status")).toHaveText(said);
      await expect(night.getByRole("listitem")).toHaveText(rows.map((row) => row.text));
    };
    await seeTheNight();
    // The night says which season it was in, and links to its page.
    await expect(night.getByRole("heading")).toContainText(SEASON);
    await expect(night.getByRole("link", { name: NIGHT })).toHaveAttribute("href", nightPath.replace("/organize", ""));

    // Narrowed to the rehearsal's season, they are the same games; the address keeps the choice
    // through a reload. Another season has none of them.
    await list.getByLabel("Season").selectOption({ label: SEASON });
    await expect(page).toHaveURL(/[?&]season=[0-9a-f-]{36}$/);
    await seeTheNight();
    await page.reload();
    await expect(list.getByLabel("Season").locator("option:checked")).toHaveText(SEASON);
    await seeTheNight();
    await list.getByLabel("Season").selectOption({ label: "Season 1" });
    await expect(list.getByRole("status")).toHaveText("No games match. Try another season or other days.");
    await expect(list.getByRole("listitem")).toHaveCount(0);

    // By days: today, on the club's clock, is the night's day, so it has them; yesterday does not.
    await list.getByRole("button", { name: "Show all games" }).click();
    await seeTheNight();
    // Exact: the night's own region is labelled with its name, whose stamp, made from the clock, can contain "to".
    await list.getByLabel("From", { exact: true }).fill(today);
    await list.getByLabel("To", { exact: true }).fill(today);
    await expect(page).toHaveURL(new RegExp(`[?&]from=${today}&to=${today}$`));
    await seeTheNight();
    await list.getByLabel("From", { exact: true }).fill("2020-01-01");
    await list.getByLabel("To", { exact: true }).fill(plusDays(today, -1));
    await expect(list.getByRole("status")).toHaveText("No games match. Try another season or other days.");
    await list.getByRole("button", { name: "Show all games" }).click();
    await seeTheNight();
  }
});

test("players say how the night was, and the organizer reads it without a name", async () => {
  // Everyone who played is asked once, on the home screen, until check-in opens for a
  // later night.
  const [answers, skips, waits] = players as [Person, Person, Person];
  const question = (page: Page) => page.getByRole("region", { name: "How was the meetup?" });
  const wish = "Anything you wish the meetup or the app did?";
  /** Loads the home screen again and waits for the answer to "which night is due?". */
  const comeBack = async (page: Page) => {
    await Promise.all([page.waitForResponse((response) => response.url().includes("/rpc/night_feedback_due")), page.goto("/")]);
    await expect(page.getByRole("heading", { name: NIGHT })).toBeVisible();
  };

  // The seed's next night starts later today and has taken check-ins since the reset, so nobody
  // is asked: the question does not sit under another night's "Check in".
  await comeBack(waits.page);
  await expect(question(waits.page)).toHaveCount(0);
  // On the club's own evening the next night's check-in is days off. With the seed's held back to
  // its start, everyone who played is asked.
  const putBack = await laterCheckInsNotOpenYet();
  try {
    // One tap answers, then one optional line.
    await answers.page.goto("/");
    await question(answers.page).getByRole("button", { name: "Not great" }).click();
    await answers.page.getByLabel(wish).fill("Round 2 started while I was still at the bar.");
    await answers.page.getByRole("button", { name: "Send" }).click();
    // The thanks stands only while the end-of-night card is read, then the card takes its place
    // (HomeCards.tsx). On a fast machine the card is there before the first look, so either will do.
    await expect(
      answers.page
        .getByRole("status")
        .filter({ hasText: "Thanks. See you at the board." })
        .or(answers.page.getByRole("region", { name: "Today, and the next meetup" }))
        .first(),
    ).toBeVisible();
    // One tap skips.
    await skips.page.goto("/");
    await question(skips.page).getByRole("button", { name: "Skip" }).click();
    await expect(question(skips.page)).toHaveCount(0);
    // The late arrival played too, and answers without a line.
    await late.page.goto("/");
    await question(late.page).getByRole("button", { name: "Great", exact: true }).click();
    await late.page.getByRole("button", { name: "No, that's all" }).click();
    // Either way the card does not come back, and someone who has not answered still has it.
    for (const person of [answers, skips, late]) {
      await comeBack(person.page);
      await expect(question(person.page)).toHaveCount(0);
    }
    await comeBack(waits.page);
    await expect(question(waits.page)).toBeVisible();

    // The organizer reads the night's answers: counts and the line, and no name anywhere.
    await organizer.goto("/organize");
    await organizer.getByRole("link", { name: "What players said" }).click();
    await expect(organizer.getByRole("heading", { level: 1, name: "What players said" })).toBeVisible();
    const said = organizer.getByRole("region", { name: NIGHT });
    await expect(said).toContainText(`2 of ${ROOM.length + 1} players answered.`);
    await expect(said.getByRole("term")).toHaveText(["Great", "Fine", "Not great"]);
    await expect(said.getByRole("definition")).toHaveText(["1", "0", "1"]);
    await expect(said.getByRole("listitem")).toHaveText(["Round 2 started while I was still at the bar.Not great"]);
    for (const person of [answers, skips, late]) await expect(organizer.getByRole("main")).not.toContainText(person.name);

    // The club's note back, "You said, we did", is gone from the app: the
    // organizer has no box to write one, and a player who comes back sees the question and no note.
    await expect(organizer.getByRole("heading", { name: "You said, we did" })).toHaveCount(0);
    await expect(organizer.getByRole("main").getByRole("textbox")).toHaveCount(0);
    await comeBack(waits.page);
    await expect(question(waits.page)).toBeVisible();
    await expect(waits.page.getByRole("region", { name: "You said, we did" })).toHaveCount(0);
  } finally {
    await putBack();
  }
});

// A second night, for a small room, played as a round robin. Its steps are in
// small-room.ts and run last, once the night above is over, with its organizer and five of its
// players on the phones they are already signed in on.
smallRoomNight(() => ({
  organizer,
  players: players.slice(0, 5),
  season: SEASON,
  stamp: STAMP,
  today: clubToday(),
  startsAt: clubStart(),
}));

// A third night, short, with requested byes. Its steps are in
// requested-byes.ts and run after the small room's, with the same organizer and four of its players.
requestedByesNight(() => ({
  organizer,
  players: players.slice(0, 4),
  season: SEASON,
  stamp: STAMP,
  today: clubToday(),
  startsAt: clubStart(),
}));

// Another short night, in two rating sections. Its steps are in
// sections-night.ts and run after the requested byes', with the same organizer and five players.
sectionsNight(() => ({
  organizer,
  players: players.slice(0, 5),
  season: SEASON,
  stamp: STAMP,
  today: clubToday(),
  startsAt: clubStart(),
}));

// A social meetup that keeps finding games. Its steps are in social-meetup.ts and
// run after the sections night's, with the same organizer and four players.
socialMeetup(() => ({
  organizer,
  players: players.slice(0, 4),
  season: SEASON,
  stamp: STAMP,
  today: clubToday(),
  startsAt: clubStart(),
}));

// After those four, a fifth and shorter night on the same evening, with the first night's people,
// for what the organizer's page does when the night moves on under it. It is here,
// after the other nights have closed, because the home screen shows one night: a file of its own,
// run beside this one, would take the home screen from the rehearsal's players or lose it to them.
// From here the organizer's phone is 390x844, the size the QA used.
const SECOND = `Late table ${STAMP}`;
let secondPath = "";
let late1: Board[] = [];
let late2: Board[] = [];

/** The organizer looks again at the second night's page. */
async function organizerLooksAtSecond() {
  await organizer.goto(secondPath);
  await expect(organizer.getByRole("heading", { name: SECOND })).toBeVisible();
}
/** The night page's sections from the top down, by their headings as written (the screen shows them in capitals). */
const sectionsNow = () =>
  organizer
    .locator(".organize-night > section > h2:first-child, .organize-night > details > summary")
    .allTextContents()
    .then((headings) => headings.map((heading) => heading.replace(/ · \d+$/, "")));
/** The organizer sets a played result from the results board: the first-named player won. */
async function setWhiteWon(round: number, board: Board) {
  await gameRow(round, board.board).getByRole("button", { name: `${board.white.name.split(" ")[0]} won 1-0` }).click();
  await expect(gameRow(round, board.board)).toContainText(`Final: ${board.white.name} won (1-0).`);
}

test("a second night: made, opened, everyone checks in, and round 1 is paired", async () => {
  test.setTimeout(120_000);
  await organizer.setViewportSize({ width: 390, height: 844 });
  await organizer.goto("/organize");
  await organizer.getByRole("link", { name: "New meetup" }).click();
  await organizer.getByLabel("Name").fill(SECOND);
  await organizer.getByLabel("Season").selectOption({ label: SEASON });
  await organizer.getByLabel("Date").fill(clubToday());
  // A minute after the other nights, so that once all are closed the home screen shows this one,
  // the most recent. Nights starting the same minute come out by their ids, which are random, so
  // the players' phones showed another night in about half the runs.
  await organizer.getByLabel("Starts", { exact: true }).fill(clubStart().replace(/:00$/, ":01"));
  await organizer.getByLabel("Check-in opens").fill("00:00");
  await organizer.getByLabel("Check-in closes").fill("23:59");
  await organizer.getByLabel("Venue", { exact: true }).fill("The back room");
  await organizer.getByLabel("Rounds").fill("2");
  await organizer.getByLabel("Minutes", { exact: true }).fill("10");
  await organizer.getByLabel("+ sec").fill("0");
  // Paired by hand, as the first night: the steps below look at round 1 settled and round 2 not yet paired.
  await organizer.getByLabel("Start the next round by itself").uncheck();
  await organizer.getByRole("button", { name: "Save as draft" }).click();
  await expect(organizer.getByRole("heading", { name: SECOND })).toBeVisible();
  secondPath = new URL(organizer.url()).pathname;
  await organizer.getByRole("button", { name: "Open it" }).click();
  await expect(organizer.getByRole("status").filter({ hasText: "Open. Players see it on the Meetup screen." })).toBeVisible();

  for (const person of players) {
    await person.page.goto("/");
    await expect(person.page.getByRole("heading", { name: SECOND })).toBeVisible();
    await person.page.getByRole("button", { name: "Check in", exact: true }).click();
    await expect(person.page.getByRole("status").filter({ hasText: "You're checked in." })).toBeVisible();
  }
  await organizerLooksAtSecond();
  await organizer.getByRole("button", { name: "Pair round 1" }).click();
  await expect(organizer.getByRole("heading", { name: "Round 1, all boards" })).toBeVisible();
  late1 = await readBoards(1, players, 2);
  expect(late1).toHaveLength(ROOM.length / 2);
});

test("Undo after the organizer's result on a disputed report puts the report back, disputed again", async () => {
  const first = late1[0]!;
  await report(first.white, first.black, "I won");
  // Black says it's wrong: the result still counts, for an organizer to settle.
  await first.black.page.goto("/");
  await first.black.page.getByRole("button", { name: "That's wrong", exact: true }).click();
  await expect(first.black.page.getByText(WHAT_WAS_IT)).toBeVisible();
  await first.black.page.getByRole("button", { name: "I won", exact: true }).click();
  await expect(card(first.black.page)).toContainText("You said that's wrong. It counts as it is until an organizer looks.");
  await organizerLooksAtSecond();
  const row = gameRow(1, first.board);
  const disputedLine = `${first.white.name} reported 1-0. ${first.black.name} says: ${first.black.name} won (0-1). It counts as it is until you settle it.`;
  await expect(row).toContainText(disputedLine);
  // The organizer changes it to what Black says, then takes that back.
  await row.getByRole("button", { name: "Change it" }).click();
  await row.getByRole("button", { name: `${first.black.name.split(" ")[0]} won 0-1` }).click();
  await expect(row).toContainText(`Final: ${first.black.name} won (0-1).`);
  await row.locator(".just-done").filter({ hasText: `Board ${first.board} changed to 0-1.` }).getByRole("button", { name: "Undo" }).click();
  // The report is back, and so is the dispute: not a plain correction back.
  await expect(row).toContainText(disputedLine);
  // And on the reporter's phone it is their report, with Black's word against it.
  await first.white.page.goto("/");
  await expect(card(first.white.page)).toContainText(`You beat ${first.black.name}.`);
  await expect(card(first.white.page)).toContainText(`${first.black.name} says that's wrong. It counts as it is until an organizer looks.`);
  // Settled for the rest of the rehearsal: the result stands.
  await organizerLooksAtSecond();
  await gameRow(1, first.board).getByRole("button", { name: "It stands" }).click();
  await expect(gameRow(1, first.board)).toContainText(`Final: ${first.white.name} won (1-0).`);
});

test("the organizer's own tap on the round's last result keeps its Undo in reach", async () => {
  await organizerLooksAtSecond();
  // Board 1 is settled already, by "It stands" in the test before.
  for (const board of late1.slice(1, -1)) await setWhiteWon(1, board);
  // The last table's result, tapped from far down the page: the round is then settled, and the
  // sections change places, with pairing round 2 first.
  const last = late1.at(-1)!;
  const row = gameRow(1, last.board);
  await row.scrollIntoViewIfNeeded();
  expect(await organizer.evaluate(() => scrollY), "the organizer is scrolled down to the last board").toBeGreaterThan(400);
  await row.getByRole("button", { name: `${last.white.name.split(" ")[0]} won 1-0` }).click();
  await expect.poll(sectionsNow).toEqual(["Rounds", "Results, round 1", "More for today"]);
  // What the tap set, with Undo, is still on the screen, and Undo takes it back.
  const line = organizer.locator(".just-done").filter({ hasText: `Board ${last.board} set to 1-0.` });
  await expect(line).toBeInViewport();
  // The page takes no tap for a moment after its sections move; on a slow machine Undo can be
  // reached inside that moment, so wait it out as the organizer's next tap does below.
  await organizer.waitForTimeout(2_000);
  await line.getByRole("button", { name: "Undo" }).click();
  await expect(row).toContainText("No result yet.");
  // Taken back, the round is in play again and its results come first. Once the page has settled
  // (it takes no tap for a moment after its sections move), the right result goes in.
  await expect.poll(sectionsNow).toEqual(["Results, round 1", "Rounds", "More for today"]);
  await organizer.waitForTimeout(2_000);
  await row.scrollIntoViewIfNeeded();
  await setWhiteWon(1, last);
  await expect(line).toBeInViewport();
});

test("a look again that brings the round's last result leaves the organizer typing where they are", async () => {
  test.setTimeout(90_000);
  await organizerLooksAtSecond();
  await organizer.getByRole("button", { name: "Pair round 2" }).click();
  await expect(organizer.getByRole("heading", { name: "Round 2, all boards" })).toBeVisible();
  late2 = await readBoards(2, players, 2);
  await organizerLooksAtSecond();
  for (const board of late2.slice(0, -1)) await setWhiteWon(2, board);

  // A fresh look at the page, so its next look again is twenty seconds off; then the organizer
  // starts looking someone up.
  await organizerLooksAtSecond();
  await openMore(organizer);
  const field = organizer.getByLabel("Check in someone else");
  await field.scrollIntoViewIfNeeded();
  await field.click();
  await field.pressSequentially("Zo");
  // Meanwhile the last table reports from a phone.
  const last = late2.at(-1)!;
  await report(last.white, last.black, "I won");
  // The page looks again by itself, and the round is settled: closing comes first now.
  await expect
    .poll(sectionsNow, { timeout: 35_000 })
    .toEqual(["Close the meetup", "Results, round 2", "Earlier rounds, to correct", "More for today"]);
  await expect(field).toBeInViewport();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("Zo");
  await organizer.keyboard.type("e");
  await expect(field).toHaveValue("Zoe");
  await field.fill("");
});

test("both players of a reported result can say they're leaving", async () => {
  const last = late2.at(-1)!;
  await last.white.page.goto("/");
  await expect(card(last.white.page)).toContainText(`You beat ${last.black.name}.`);
  await expect(last.white.page.getByRole("button", { name: "I'm leaving" })).toBeVisible();
  // There is no confirm step: the other player is told, can say it's wrong, and has nothing
  // else to answer, so they can leave too.
  await last.black.page.goto("/");
  await expect(card(last.black.page)).toContainText(THEY_SAY["I won"](last.white.name, "White"));
  await expect(last.black.page.getByRole("button", { name: "That's wrong", exact: true })).toBeVisible();
  await expect(last.black.page.getByRole("button", { name: "I'm leaving" })).toBeVisible();
  await last.black.page.screenshot({ path: test.info().outputPath("hotfix-leaving-their-report.png"), fullPage: true });
});

test("a dispute sent after the night is closed says the night was closed", async () => {
  const last = late2.at(-1)!;
  await organizerLooksAtSecond();
  const close = organizer.getByRole("region", { name: "Close the meetup" });
  await close.getByRole("button", { name: "Close the meetup" }).click();
  const closing = organizer.getByRole("alertdialog", { name: `Close ${SECOND}? All 2 rounds have been played. A closed meetup can't be reopened in the app.` });
  await expect(closing).toBeVisible();
  // Nothing waits on the other player any more, so the sheet says nothing of it.
  await expect(closing.getByText(/still waiting on the other player/)).toHaveCount(0);
  await organizer.screenshot({ path: test.info().outputPath("hotfix-close-sheet-waiting.png") });

  // The other player has the report on their phone, and starts to say it's wrong.
  const page = last.black.page;
  await page.goto("/");
  await expect(card(page)).toContainText(THEY_SAY["I won"](last.white.name, "White"));
  await page.getByRole("button", { name: "That's wrong", exact: true }).click();
  await expect(page.getByText(WHAT_WAS_IT)).toBeVisible();

  // The phone hears the close on the night's channel and would draw the night as over, taking the
  // sheet with it before the tap. So its reads wait, as on a slow connection, until the
  // answer has been refused. Only the answer itself goes straight through.
  let letReadsThrough = () => {};
  const answered = new Promise<void>((resolve) => (letReadsThrough = resolve));
  const theApi = /\/(rest|functions)\/v1\//;
  await page.route(theApi, async (route) => {
    const request = route.request();
    const theAnswer = request.method() === "POST" && request.url().includes("/rest/v1/result_flags");
    if (!theAnswer) await answered;
    await route.fallback();
  });

  // The organizer closes before the answer is sent.
  await closing.getByRole("button", { name: "Close the meetup" }).click();
  await expect(organizer.getByRole("status").filter({ hasText: "Closed after all 2 rounds." })).toBeVisible();

  // The database refuses it (403), and the player is told why, not to check their connection.
  const refused = page.waitForResponse((response) => response.url().includes("/rest/v1/result_flags"));
  await page.getByRole("button", { name: "I won", exact: true }).click();
  expect((await refused).status()).toBe(403);
  letReadsThrough();
  await page.unroute(theApi);
  await expect(
    page.getByText(
      "The meetup was closed before your answer got there, so the result stands as it was reported. If it's wrong, find an organizer. They can still correct it.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "This meetup is over." })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("hotfix-closed-first.png") });
});
