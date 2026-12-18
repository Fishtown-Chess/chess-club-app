import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";
import { openMore } from "./signing-in";

// A small-room night, played as a round robin. Not a test file of its own:
// rehearsal.e2e.ts calls smallRoomNight() after its nine-player Swiss night is over, and these steps
// run last, with that night's organizer and five of its players, who are already signed in on their
// own phones. The seed's two organizers are taken by other test files, and a second night being
// played beside the rehearsal's would take the home screen from it, so a file of its own could not
// run alongside the others.
//
// The organizer makes a second night. Two players check in, and no round robin is on offer; three
// more do, and it is. The organizer pairs round 1 as a round robin, takes it back, and pairs it
// again. Then five rounds: each player finds their board, or that they sit out, on their own phone,
// and one player of each board reports the result. Pairing the next round settles them, and closing
// the night settles the last. At the end everyone has played everyone once, sat out once, and had
// White twice and Black twice, and the final table adds up.

const expect = baseExpect.configure({ timeout: 20_000 });

export interface SmallRoom {
  /** The organizer's phone, signed in. */
  organizer: Page;
  /** Five players' phones, signed in, each with the name on their profile. */
  players: { name: string; page: Page }[];
  /** A season to put the night in, by name. */
  season: string;
  /** What makes this run's names its own. */
  stamp: string;
  /** Today on the club's clock, as YYYY-MM-DD, and a start time that has passed, as HH:MM. */
  today: string;
  startsAt: string;
}

/** The player's own game, at the top of the home screen. */
const card = (page: Page) => page.getByRole("status", { name: "Your game" });

/**
 * What a player's card says about their game: the board's number, large at the right; the
 * two players on rows of their own, "White: Ada Quill 1800" and "Black: Ben Okafor (you) 1700";
 * and "You have Black." under them.
 */
export async function readCard(mine: Locator): Promise<{ board: number; colour: "White" | "Black"; opponent: string }> {
  const board = Number(await mine.locator(".your-board").textContent());
  const rows = (await mine.getByRole("listitem").allTextContents()).map((row) => /^(White|Black): (.+?)( \(you\))?(?: \d+)?$/.exec(row.trim()));
  const you = rows.find((row) => row?.[3] !== undefined);
  const them = rows.find((row) => row !== null && row !== you);
  baseExpect(you && them, `the card has the player and an opponent:\n${await mine.textContent()}`).toBeTruthy();
  await baseExpect(mine).toContainText(`You have ${you![1]}.`);
  return { board, colour: you![1] as "White" | "Black", opponent: them![2]! };
}

/** The round the home screen's line says is in play. */
const roundLine = (page: Page) => page.locator(".tonight-round");

interface RoundRead {
  boards: { board: number; white: string; black: string }[];
  bye: string;
}

/** "1", "½", "2½": points as the tables write them. */
const formatPoints = (value: number) => {
  const whole = Math.floor(value);
  if (value - whole < 0.5) return String(whole);
  return whole === 0 ? "½" : `${whole}½`;
};

export function smallRoomNight(room: () => SmallRoom) {
  let night = "";
  let nightPath = "";
  let firstBye = "";
  const rounds: RoundRead[] = [];
  const points = new Map<string, number>();
  const seasonPoints = new Map<string, number>();

  const organizerLooks = async () => {
    const { organizer } = room();
    await organizer.goto(nightPath);
    await expect(organizer.getByRole("heading", { name: night })).toBeVisible();
    // Pairing is folded once the last round is settled.
    await openMore(organizer);
    return organizer.getByRole("region", { name: "Rounds" });
  };

  /** Reads a round off the five phones: each player on one board with an opponent who agrees, or sitting out. */
  const readRound = async (number: number): Promise<RoundRead> => {
    const { players } = room();
    const seen = new Map<number, { white?: string; black?: string }>();
    /** Who each phone says its player is up against. */
    const against = new Map<string, string>();
    const byes: string[] = [];
    for (const person of players) {
      await person.page.goto("/");
      await expect(person.page.getByRole("heading", { name: night })).toBeVisible();
      const mine = card(person.page);
      await expect(roundLine(person.page)).toHaveText(new RegExp(`^Round ${number}( of \\d+)?$`));
      await expect(mine).toBeVisible();
      const text = await mine.innerText();
      if (/\bBye\b/.test(text)) {
        // In a round robin of five everyone sits out once, so every bye is a first.
        await expect(mine).toContainText(
          "There's an odd number in the room, so each round one person sits out. Your first bye of the meetup counts as a win. This round it's you.",
        );
        byes.push(person.name);
        continue;
      }
      const { board, colour, opponent } = await readCard(mine);
      const entry = seen.get(board) ?? {};
      const side = colour === "White" ? "white" : "black";
      expect(entry[side], `two players on board ${board} with ${colour}`).toBeUndefined();
      entry[side] = person.name;
      seen.set(board, entry);
      against.set(person.name, opponent);
    }
    expect(byes, `round ${number}: one of five sits out`).toHaveLength(1);
    const boards = [...seen.entries()]
      .sort(([a], [b]) => a - b)
      .map(([board, { white, black }]) => {
        expect(white !== undefined && black !== undefined, `round ${number}, board ${board} has two players`).toBe(true);
        // The two phones on a board name each other.
        expect([against.get(white!), against.get(black!)], `round ${number}, board ${board}`).toEqual([black, white]);
        return { board, white: white!, black: black! };
      });
    expect(boards.map((b) => b.board)).toEqual([1, 2]);
    return { boards, bye: byes[0]! };
  };

  /**
   * A player reports their own game from the card: the button, the question, "Report it". The
   * round's last report pairs the next round in the same request, so with `next`
   * the card is already that round's.
   */
  const report = async (page: Page, say: "I won" | "Draw", next?: number) => {
    await page.goto("/");
    await page.getByRole("button", { name: say, exact: true }).click();
    await page.getByRole("button", { name: "Report it" }).click();
    if (next === undefined) await expect(card(page)).toContainText(say === "I won" ? /You beat / : /You drew with /);
    else await expect(page.locator(".tonight-round")).toHaveText(`Round ${next} of 5`);
  };

  /**
   * Plays a round out. White reports a win on board 1. On board 2 Black reports a draw in the odd
   * rounds and a win in the even ones, so the table has more to say than five players level.
   */
  const playRound = async (round: RoundRead, number: number) => {
    const { players } = room();
    const pageOf = (name: string) => players.find((person) => person.name === name)!.page;
    const add = (map: Map<string, number>, name: string, by: number) => map.set(name, (map.get(name) ?? 0) + by);
    const won = (winner: string, loser: string) => {
      add(points, winner, 1);
      add(points, loser, 0);
      add(seasonPoints, winner, 10);
      add(seasonPoints, loser, 2);
    };
    const [one, two] = round.boards as [RoundRead["boards"][number], RoundRead["boards"][number]];
    await report(pageOf(one.white), "I won");
    won(one.white, one.black);
    // Board 2's is the round's last report: it pairs the next round, but for the fifth.
    const next = number < 5 ? number + 1 : undefined;
    if (number % 2 === 1) {
      await report(pageOf(two.black), "Draw", next);
      for (const name of [two.white, two.black]) {
        add(points, name, 0.5);
        add(seasonPoints, name, 6);
      }
    } else {
      await report(pageOf(two.black), "I won", next);
      won(two.black, two.white);
    }
    // A first bye of the night is a point, and the season points of a win. In a
    // round robin of five nobody has a second.
    add(points, round.bye, 1);
    add(seasonPoints, round.bye, 10);
  };

  test("a small room: the organizer makes a second night, and a round robin is on offer only once it fits", async () => {
    test.setTimeout(120_000);
    const { organizer, players, season, stamp, today, startsAt } = room();
    expect(players).toHaveLength(5);
    night = `Small room ${stamp}`;
    await organizer.goto("/organize");
    await organizer.getByRole("link", { name: "New meetup" }).click();
    await organizer.getByLabel("Name").fill(night);
    await organizer.getByLabel("Season").selectOption({ label: season });
    await organizer.getByLabel("Date").fill(today);
    // Started already, so it is the night being played and every phone's home screen shows it,
    // ahead of the night just closed; check-in is open for the whole day.
    await organizer.getByLabel("Starts", { exact: true }).fill(startsAt);
    await organizer.getByLabel("Check-in opens").fill("00:00");
    await organizer.getByLabel("Check-in closes").fill("23:59");
    await organizer.getByLabel("Venue", { exact: true }).fill("The back room");
    await organizer.getByLabel("Rounds").fill("5");
    await organizer.getByLabel("Minutes", { exact: true }).fill("10");
    await organizer.getByLabel("+ sec").fill("0");
    await organizer.getByRole("button", { name: "Save as draft" }).click();
    await expect(organizer.getByRole("heading", { name: night })).toBeVisible();
    nightPath = new URL(organizer.url()).pathname;
    expect(nightPath).toMatch(/^\/organize\/nights\/[0-9a-f-]{36}$/);
    await organizer.getByRole("button", { name: "Open it" }).click();
    await expect(organizer.getByRole("status").filter({ hasText: "Open. Players see it on the Meetup screen." })).toBeVisible();

    const checkIn = async (page: Page) => {
      await page.goto("/");
      await expect(page.getByRole("heading", { name: night })).toBeVisible();
      await page.getByRole("button", { name: "Check in", exact: true }).click();
      await expect(page.getByRole("status").filter({ hasText: "You're checked in." })).toBeVisible();
    };

    // Two in the room: Swiss pairing only. A round robin is for three or more.
    for (const person of players.slice(0, 2)) await checkIn(person.page);
    let section = await organizerLooks();
    await expect(section).toContainText("2 checked in.");
    await expect(section.getByRole("button", { name: "Pair round 1" })).toBeVisible();
    await expect(section.getByRole("heading", { name: "Or a round robin" })).toHaveCount(0);
    await expect(section.getByRole("button", { name: "Pair a round robin" })).toHaveCount(0);

    // Five: everyone can play everyone in the night's five rounds, so it is offered, and it says what it means.
    for (const person of players.slice(2)) await checkIn(person.page);
    section = await organizerLooks();
    await expect(section).toContainText("5 checked in.");
    await expect(section.getByRole("heading", { name: "Or a round robin" })).toBeVisible();
    await expect(section).toContainText("With 5 here, everyone can play everyone once in 5 rounds, and nobody meets twice.");
    await expect(section).toContainText("It needs the same players for the whole meetup. If someone arrives late or leaves, the rounds left are paired as a Swiss.");
    await expect(section).toContainText("The choice is made when round 1 is paired.");
    // The Swiss is still the main button, and it is the organizer who chooses.
    await expect(section.getByRole("button", { name: "Pair round 1" })).toBeVisible();
    // Who sits out each round is behind a line under the offer: the organizer opens it to read it.
    await section.getByText("What that means for the meetup").click();
    const sitsOut = /a different one every time\. (.+?) sits out round 1\./.exec(await section.innerText());
    expect(sitsOut, "the offer names who sits out round 1").not.toBeNull();
    firstBye = sitsOut![1]!;
    expect(players.map((person) => person.name)).toContain(firstBye);
    await organizer.screenshot({ path: test.info().outputPath("small-room-offer.png"), fullPage: true });
  });

  test("a small room: the organizer pairs a round robin, takes it back, and pairs it again", async () => {
    test.setTimeout(120_000);
    const { organizer } = room();
    let section = await organizerLooks();
    await section.getByRole("button", { name: "Pair a round robin" }).click();
    await expect(organizer.getByRole("heading", { name: "Round 1, all boards" })).toBeVisible();
    await expect(organizer.getByRole("region", { name: "Rounds" })).toContainText(
      "A round robin: everyone plays everyone once. Round 2 of 5 is next.",
    );
    const first = await readRound(1);
    // The offer said who would sit out, and they do.
    expect(first.bye).toBe(firstBye);

    // Nobody has played, so the pairing can be undone, and both ways of pairing are on offer again.
    section = await organizerLooks();
    await section.getByRole("button", { name: "Undo the pairing, for a late arrival" }).click();
    await organizer.getByRole("button", { name: "Yes, undo the pairing" }).click();
    await expect(organizer.getByRole("region", { name: "Rounds" }).getByRole("button", { name: "Pair a round robin" })).toBeVisible();
    await expect(organizer.getByRole("region", { name: "Rounds" }).getByRole("button", { name: "Pair round 1" })).toBeVisible();
    await expect(organizer.getByRole("heading", { name: "Round 1, all boards" })).toHaveCount(0);

    // Chosen again, it is the same round. The page is loaded afresh first: for a moment after its
    // sections change places it takes no tap, and the round coming off the page moves them.
    section = await organizerLooks();
    await section.getByRole("button", { name: "Pair a round robin" }).click();
    await expect(organizer.getByRole("heading", { name: "Round 1, all boards" })).toBeVisible();
    // The choice is made: nothing more is offered.
    await expect(organizer.getByRole("button", { name: "Pair a round robin" })).toHaveCount(0);
    const again = await readRound(1);
    expect(again).toEqual(first);
    rounds.push(again);

    // The big screen shows a round from the schedule like any other: the two boards with the
    // players the phones were given, who sits out, and the whole room beside them.
    await organizerLooks();
    await organizer.getByRole("link", { name: "Put it on the big screen" }).click();
    await expect(organizer.getByRole("heading", { level: 1, name: night })).toBeVisible();
    await expect(organizer.getByText("Round 1 of 5")).toBeVisible();
    await expect(organizer.getByText("0 of 2 boards finished")).toBeVisible();
    const rows = organizer.getByRole("table", { name: "Round 1 pairings" }).getByRole("row");
    await expect(rows).toHaveCount(3);
    for (const board of again.boards) {
      await expect(rows.nth(board.board)).toHaveText(`${board.board}${board.white}${board.black}Still playing`);
    }
    await expect(organizer.locator(".big-bye")).toContainText(`Bye ${again.bye}`);
    await expect(organizer.getByRole("region", { name: "Standings so far" }).getByRole("listitem")).toHaveCount(5);
    await organizer.getByRole("link", { name: "Back to the app" }).click();
    await expect(organizer.getByRole("region", { name: "Rounds" })).toContainText(
      "A round robin: everyone plays everyone once. Round 2 of 5 is next.",
    );
  });

  test("a small room: five rounds from the schedule, each player on their own phone", async () => {
    test.setTimeout(300_000);
    const { organizer, players } = room();
    for (let number = 1; number <= 5; number++) {
      await playRound(rounds[number - 1]!, number);
      const section = await organizerLooks();
      if (number === 5) {
        await expect(section).toContainText("All 5 rounds are paired.");
        break;
      }
      // The round's last report paired the next one, in the same request, from the
      // schedule: no round robin is asked for, the night is one. Nobody tapped "Pair round".
      await expect(organizer.getByRole("heading", { name: `Round ${number + 1}, all boards` })).toBeVisible();
      await expect(section.getByRole("button", { name: `Pair round ${number + 1}` })).toHaveCount(0);
      rounds.push(await readRound(number + 1));
    }

    // Everyone met everyone exactly once, sat out exactly once, and had White twice and Black twice.
    const names = players.map((person) => person.name).sort();
    const meetings = rounds.flatMap((round) => round.boards.map((board) => [board.white, board.black].sort().join(" v ")));
    expect(meetings).toHaveLength(10);
    expect(new Set(meetings).size, `ten different pairings: ${meetings.join(", ")}`).toBe(10);
    expect(rounds.map((round) => round.bye).sort()).toEqual(names);
    for (const name of names) {
      const whites = rounds.flatMap((round) => round.boards).filter((board) => board.white === name).length;
      const blacks = rounds.flatMap((round) => round.boards).filter((board) => board.black === name).length;
      expect([whites, blacks], `${name}'s colours`).toEqual([2, 2]);
    }
    await organizer.screenshot({ path: test.info().outputPath("small-room-last-round.png"), fullPage: true });
  });

  test("a small room: the organizer closes the night, and the table adds up on every phone", async () => {
    test.setTimeout(120_000);
    const { organizer, players } = room();
    await organizerLooks();
    await organizer.getByRole("region", { name: "Close the meetup" }).getByRole("button", { name: "Close the meetup" }).click();
    const closing = organizer.getByRole("alertdialog", { name: `Close ${night}? All 5 rounds have been played. A closed meetup can't be reopened in the app.` });
    await closing.getByRole("button", { name: "Close the meetup" }).click();
    await expect(
      organizer.getByRole("status").filter({ hasText: "Closed after all 5 rounds. The final table and the season points are written." }),
    ).toBeVisible();
    await organizer.getByRole("link", { name: "See the final table" }).click();
    await expect(organizer.getByRole("heading", { name: night })).toBeVisible();
    const tablePath = new URL(organizer.url()).pathname;

    // The night's own page, not the home screen: two nights closed today, and home shows one of them.
    for (const person of players) {
      await person.page.goto(tablePath);
      await expect(person.page.getByRole("heading", { name: night })).toBeVisible();
      const table = person.page.getByRole("region", { name: "Final table" });
      await expect(table.getByRole("row").filter({ hasText: "(you)" })).toHaveCount(1);
      for (const other of players) {
        // By the name cell: a row's other cells can name the players it met.
        const row = table.getByRole("row").filter({ has: person.page.locator(".standing-name", { hasText: other.name }) });
        await expect(row).toHaveCount(1);
        await expect(row.locator("td.night-points"), `${other.name}'s points`).toHaveText(formatPoints(points.get(other.name)!));
        await expect(row.locator("td.night-season"), `${other.name}'s season points`).toHaveText(String(seasonPoints.get(other.name)!));
      }
    }
    await players[0]!.page.screenshot({ path: test.info().outputPath("small-room-final-table.png"), fullPage: true });
  });
}
