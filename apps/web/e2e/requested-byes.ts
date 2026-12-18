import { expect as baseExpect, test, type Page } from "@playwright/test";
import { closeWhosComing, openMore, whosComing } from "./signing-in";
import { readCard, type SmallRoom } from "./small-room";

// A short night with requested byes. Not a test file of its own: rehearsal.e2e.ts
// calls requestedByesNight() last, after the small room's night, with that night's organizer and
// four of its players, who are signed in on their own phones, for the same reasons small-room.ts
// gives.
//
// The organizer makes a night of three rounds and four players check in. On their own phones one
// asks to sit round 1 out; the others see it on the list of who is here; another asks for round 2
// and takes it back, which leaves Undo for a moment. The organizer's page names who sits round 1 out
// before the tap, and the organizer gives a third player a bye for round 2. Round 1 has three
// playing, so one of them has the odd-room bye and the one who asked has no points for it; round 2
// the same with the organizer's; round 3 everyone plays. Each player reads their own card every
// round, White reports a win on every board, and the final table gives a requested bye nothing, on
// the night or for the season.

const expect = baseExpect.configure({ timeout: 20_000 });

/** The player's own game, at the top of the home screen. */
const card = (page: Page) => page.getByRole("status", { name: "Your game" });

/** "1", "½", "2½": points as the tables write them. */
const formatPoints = (value: number) => {
  const whole = Math.floor(value);
  if (value - whole < 0.5) return String(whole);
  return whole === 0 ? "½" : `${whole}½`;
};

type Seat = { kind: "asked" } | { kind: "bye" } | { kind: "board"; board: number; colour: "White" | "Black"; against: string };

export function requestedByesNight(room: () => Omit<SmallRoom, "players"> & { players: { name: string; page: Page }[] }) {
  let night = "";
  let nightPath = "";
  const points = new Map<string, number>();
  const seasonPoints = new Map<string, number>();
  /** Odd-room byes so far, by player: only the first of the night scores. */
  const byes = new Map<string, number>();
  const add = (map: Map<string, number>, name: string, by: number) => map.set(name, (map.get(name) ?? 0) + by);

  const organizerLooks = async () => {
    const { organizer } = room();
    await organizer.goto(nightPath);
    await expect(organizer.getByRole("heading", { name: night })).toBeVisible();
    // Pairing is folded once the last round is settled.
    await openMore(organizer);
    return organizer.getByRole("region", { name: "Rounds" });
  };

  /** What each phone says its player has in round `number`. */
  const readRound = async (number: number): Promise<Map<string, Seat>> => {
    const seats = new Map<string, Seat>();
    for (const person of room().players) {
      await person.page.goto("/");
      await expect(person.page.getByRole("heading", { name: night })).toBeVisible();
      const mine = card(person.page);
      // The line above the card says which round is in play.
      await expect(person.page.locator(".tonight-round")).toHaveText(`Round ${number} of 3`);
      await expect(mine).toBeVisible();
      const text = await mine.innerText();
      if (text.includes("You asked to sit this round out, so there are no points for it.")) seats.set(person.name, { kind: "asked" });
      else if (text.includes("There's an odd number in the room")) seats.set(person.name, { kind: "bye" });
      else {
        const { board, colour, opponent } = await readCard(mine);
        seats.set(person.name, { kind: "board", board, colour, against: opponent });
      }
    }
    return seats;
  };

  /** Every White reports a win from their own card, and the points are counted as the rules count them. */
  const playRound = async (seats: Map<string, Seat>) => {
    for (const person of room().players) {
      const seat = seats.get(person.name)!;
      // A requested bye is worth nothing, so the player is on the table at 0 for it.
      if (seat.kind === "asked") add(points, person.name, 0);
      if (seat.kind === "bye") {
        // A first bye is a point and a win's season points, a second nothing. A
        // requested bye before it does not make it a second.
        const first = !byes.has(person.name);
        add(byes, person.name, 1);
        add(points, person.name, first ? 1 : 0);
        add(seasonPoints, person.name, first ? 10 : 0);
      }
      if (seat.kind !== "board") continue;
      if (seat.colour === "White") {
        await person.page.goto("/");
        await person.page.getByRole("button", { name: "I won", exact: true }).click();
        await person.page.getByRole("button", { name: "Report it" }).click();
        await expect(card(person.page)).toContainText(/You beat /);
        add(points, person.name, 1);
        add(seasonPoints, person.name, 10);
      } else {
        add(points, person.name, 0);
        add(seasonPoints, person.name, 2);
      }
    }
  };

  test("requested byes: players ask on their phones, one takes it back, and the organizer sees and gives one", async () => {
    test.setTimeout(180_000);
    const { organizer, players, season, stamp, today, startsAt } = room();
    expect(players).toHaveLength(4);
    night = `Byes night ${stamp}`;
    await organizer.goto("/organize");
    await organizer.getByRole("link", { name: "New meetup" }).click();
    await organizer.getByLabel("Name").fill(night);
    await organizer.getByLabel("Season").selectOption({ label: season });
    await organizer.getByLabel("Date").fill(today);
    await organizer.getByLabel("Starts", { exact: true }).fill(startsAt);
    await organizer.getByLabel("Check-in opens").fill("00:00");
    await organizer.getByLabel("Check-in closes").fill("23:59");
    await organizer.getByLabel("Venue", { exact: true }).fill("The back room");
    await organizer.getByLabel("Rounds").fill("3");
    await organizer.getByLabel("Minutes", { exact: true }).fill("10");
    await organizer.getByLabel("+ sec").fill("0");
    // Paired by hand, so a bye can be asked for between rounds (the next round is otherwise paired
    // with the last result unless told not to).
    await organizer.getByLabel("Start the next round by itself").uncheck();
    await organizer.getByRole("button", { name: "Save as draft" }).click();
    await expect(organizer.getByRole("heading", { name: night })).toBeVisible();
    nightPath = new URL(organizer.url()).pathname;
    await organizer.getByRole("button", { name: "Open it" }).click();
    await expect(organizer.getByRole("status").filter({ hasText: "Open. Players see it on the Meetup screen." })).toBeVisible();

    for (const person of players) {
      await person.page.goto("/");
      await expect(person.page.getByRole("heading", { name: night })).toBeVisible();
      await person.page.getByRole("button", { name: "Check in", exact: true }).click();
      await expect(person.page.getByRole("status").filter({ hasText: "You're checked in." })).toBeVisible();
    }

    // The first asks to sit round 1 out: one tap for the question, one for the round, nothing more.
    const [asker, changesMind, given] = players as [(typeof players)[number], (typeof players)[number], (typeof players)[number]];
    await asker.page.getByRole("button", { name: "I have to miss a round" }).click();
    await expect(asker.page.getByText("Which round will you miss?")).toBeVisible();
    // Three rounds: any of them can be asked for, the last included.
    await expect(asker.page.getByRole("button", { name: /^Round \d$/ })).toHaveText(["Round 1", "Round 2", "Round 3"]);
    await asker.page.getByRole("button", { name: "Round 1", exact: true }).click();
    await expect(asker.page.getByText("You're sitting out round 1, for no points.")).toBeVisible();
    await expect(asker.page.getByRole("button", { name: "Take it back" })).toBeVisible();
    await asker.page.screenshot({ path: test.info().outputPath("byes-player-waiting.png"), fullPage: true });

    // Everyone sees who has asked, on the list of who is here (US Chess: post bye requests for all
    // to see).
    await changesMind.page.goto("/");
    const hereList = await whosComing(changesMind.page, "Here");
    await expect(hereList.getByRole("listitem").filter({ hasText: asker.name })).toContainText("Sitting out round 1");
    await closeWhosComing(changesMind.page);

    // The second asks for round 2 and takes it back, which leaves Undo for a moment.
    await changesMind.page.getByRole("button", { name: "I have to miss a round" }).click();
    await changesMind.page.getByRole("button", { name: "Round 2", exact: true }).click();
    await expect(changesMind.page.getByText("You're sitting out round 2, for no points.")).toBeVisible();
    await expect(changesMind.page.getByRole("button", { name: "Take it back" })).toBeEnabled();
    await changesMind.page.getByRole("button", { name: "Take it back" }).click();
    await expect(changesMind.page.getByText("You'll play round 2 after all.")).toBeVisible();
    await expect(changesMind.page.getByRole("button", { name: "Undo", exact: true })).toBeVisible();

    // Before the tap the organizer reads who sits round 1 out, and that three play.
    const section = await organizerLooks();
    await expect(section).toContainText(`4 checked in. ${asker.name} sits round 1 out, for no points.`);
    await expect(section).toContainText("If paired now,");
    const asked = organizer.getByRole("region", { name: "Asked to sit out" });
    await expect(asked.getByRole("listitem")).toHaveText([`${asker.name}, round 1Take it back`]);
    // The organizer gives the third player a bye for round 2.
    await asked.getByLabel("Give someone a bye").selectOption({ label: given.name });
    await asked.getByLabel("Which round").selectOption({ label: "Round 2" });
    await asked.getByRole("button", { name: "Sit them out" }).click();
    await expect(asked.getByRole("status")).toHaveText(`${given.name} sits round 2 out.`);
    await organizer.screenshot({ path: test.info().outputPath("byes-organizer-before-round-1.png"), fullPage: true });
    await organizerLooks();
    await expect(organizer.getByRole("region", { name: "Asked to sit out" }).getByRole("listitem")).toHaveText([
      `${asker.name}, round 1Take it back`,
      `${given.name}, round 2Take it back`,
    ]);
    // On the player's own phone, too.
    await given.page.goto("/");
    await expect(given.page.getByText("You're sitting out round 2, for no points.")).toBeVisible();
  });

  test("requested byes: three rounds, no points for those who asked, and the table adds up", async () => {
    test.setTimeout(300_000);
    const { organizer, players } = room();
    const [asker, , given] = players as [(typeof players)[number], (typeof players)[number], (typeof players)[number]];
    const sittingOut = [[asker.name], [given.name], []];
    for (let number = 1; number <= 3; number++) {
      const section = await organizerLooks();
      await section.getByRole("button", { name: `Pair round ${number}` }).click();
      await expect(organizer.getByRole("heading", { name: `Round ${number}, all boards` })).toBeVisible();
      const seats = await readRound(number);
      const askedNames = [...seats].filter(([, seat]) => seat.kind === "asked").map(([name]) => name);
      const byes = [...seats].filter(([, seat]) => seat.kind === "bye").map(([name]) => name);
      expect(askedNames, `round ${number}: who sits out by request`).toEqual(sittingOut[number - 1]);
      // Three playing in rounds 1 and 2: one of them has the odd-room bye, never the one who asked.
      expect(byes, `round ${number}: the odd-room bye`).toHaveLength(number < 3 ? 1 : 0);
      for (const name of askedNames) expect(byes).not.toContain(name);
      if (number === 1) {
        // Everyone sees it on the boards list: a row of its own, after the bye. While the round is
        // on the list is folded behind "All N boards", so it is opened first.
        await asker.page.locator("details.all-boards:not([open]) > summary").click();
        const boards = asker.page.getByRole("region", { name: "Round 1" });
        await expect(boards).toContainText("Asked to sit this round out");
        await expect(boards).toContainText("Sat out");
        await asker.page.screenshot({ path: test.info().outputPath("byes-player-round-1.png"), fullPage: true });
        // And they can still ask for another round: there is no one-a-night limit.
        await expect(asker.page.getByRole("button", { name: "I have to miss a round" })).toHaveCount(1);
      }
      await playRound(seats);
    }

    await organizerLooks();
    await organizer.getByRole("region", { name: "Close the meetup" }).getByRole("button", { name: "Close the meetup" }).click();
    const closing = organizer.getByRole("alertdialog", { name: `Close ${night}? All 3 rounds have been played. A closed meetup can't be reopened in the app.` });
    await closing.getByRole("button", { name: "Close the meetup" }).click();
    await expect(organizer.getByRole("status").filter({ hasText: "Closed after all 3 rounds." })).toBeVisible();
    await organizer.getByRole("link", { name: "See the final table" }).click();
    await expect(organizer.getByRole("heading", { name: night })).toBeVisible();
    const tablePath = new URL(organizer.url()).pathname;
    for (const person of players) {
      await person.page.goto(tablePath);
      const table = person.page.getByRole("region", { name: "Final table" });
      for (const other of players) {
        // By the name cell: a row's other cells can name the players it met.
        const row = table.getByRole("row").filter({ has: person.page.locator(".standing-name", { hasText: other.name }) });
        await expect(row.locator("td.night-points"), `${other.name}'s points`).toHaveText(formatPoints(points.get(other.name)!));
        await expect(row.locator("td.night-season"), `${other.name}'s season points`).toHaveText(String(seasonPoints.get(other.name)!));
      }
    }
    await asker.page.screenshot({ path: test.info().outputPath("byes-final-table.png"), fullPage: true });
  });
}
