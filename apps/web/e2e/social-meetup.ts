import { expect as baseExpect, test, type Page } from "@playwright/test";
import { type SmallRoom } from "./small-room";

// A social meetup that keeps finding games, the first walk through
// one from end to end. Not a test file of its own: rehearsal.e2e.ts calls socialMeetup() after the
// sections night, with that night's organizer and four of its players, who are signed in on their
// own phones, for the reasons small-room.ts gives.
//
// The organizer makes a social meetup with three boards in the room and opens it. Four players
// check in. Its start is past, so the every-minute job may pair whoever is in as they arrive, and
// whoever comes after that gets a board as they check in; "Pair now" pairs the rest.
// Each phone then shows a board and an opponent. One player taps "Find me a game": their game ends
// and they wait at a board, which the organizer's map and the big screen name. A player from the
// other game taps and is sent to them; the two left over tap, and one is sent to the other. The
// organizer closes the meetup, and every phone shows who played whom: all four games, the last two
// after the first two. The big screen says it is over and shows no table.

const expect = baseExpect.configure({ timeout: 20_000 });

type Person = { name: string; page: Page };

export function socialMeetup(room: () => Omit<SmallRoom, "players"> & { players: Person[] }) {
  test("a social meetup that keeps finding games: the map, the big screen and who played whom", async () => {
    // The line is the meetup rooms' Worker's. playwright.config.ts starts it when it has the stack's
    // service role key, and without it the app has no board count to fill in.
    test.skip(!process.env.VITE_ROOM_URL, "No meetup rooms: set SUPABASE_SERVICE_ROLE_KEY to the local stack's service role key");
    test.setTimeout(400_000);
    const { organizer, players, stamp, today, startsAt } = room();
    expect(players).toHaveLength(4);
    const name = `Social meetup ${stamp}`;
    await organizer.goto("/organize");
    await organizer.getByRole("link", { name: "New meetup" }).click();
    await organizer.getByLabel("Name").fill(name);
    await organizer.getByRole("radio", { name: "Social" }).check();
    await organizer.getByLabel("Date").fill(today);
    await organizer.getByLabel("Starts", { exact: true }).fill(startsAt);
    await organizer.getByLabel("Check-in opens").fill("00:00");
    await organizer.getByLabel("Check-in closes").fill("23:59");
    await organizer.getByLabel("Venue", { exact: true }).fill("The back room");
    await organizer.getByLabel("Boards in the room").fill("3");
    await organizer.getByRole("button", { name: "Save as draft" }).click();
    await expect(organizer.getByRole("heading", { name })).toBeVisible();
    const nightPath = new URL(organizer.url()).pathname;
    const id = nightPath.split("/").at(-1)!;
    await organizer.getByRole("button", { name: "Open it" }).click();
    await expect(organizer.getByRole("status").filter({ hasText: "Open. Players see it on the Meetup screen." })).toBeVisible();

    for (const person of players) {
      await person.page.goto("/");
      await expect(person.page.getByRole("heading", { name })).toBeVisible();
      await person.page.getByRole("button", { name: "Check in", exact: true }).click();
      await expect(person.page.getByRole("status").filter({ hasText: "You're checked in." })).toBeVisible();
    }

    // The job may have paired them already; if not, "Pair now". Paired, or refused because the job
    // got there first, the page reads the meetup again by itself; a reload here could cancel the tap.
    await organizer.goto(nightPath);
    const casual = organizer.getByRole("region", { name: "Social meetup" });
    const pairNow = casual.getByRole("button", { name: "Pair now" });
    const boards = casual.getByRole("list", { name: /^Boards/ });
    // isVisible() doesn't wait, so first wait for the page to say which it is.
    await expect(pairNow.or(boards).first()).toBeVisible();
    if (await pairNow.isVisible()) {
      // The job can pair them in the moment between: then the button is gone and the boards are there.
      await pairNow.click({ timeout: 5_000 }).catch(async (error: unknown) => {
        if (!(await boards.isVisible())) throw error;
      });
    }
    await expect(boards).toBeVisible();

    // Every phone has a board and someone to play.
    const card = (person: Person) => person.page.getByRole("status", { name: "Your game" });
    async function opponentOf(person: Person): Promise<Person> {
      await person.page.goto("/");
      await expect(card(person)).toContainText(/You have (White|Black)/);
      await expect(card(person).locator(".your-board")).toHaveText(/^[123]$/);
      const text = await card(person).innerText();
      const opponent = players.find((other) => other !== person && text.includes(other.name));
      expect(opponent, `${person.name}'s opponent on the card: ${text}`).toBeDefined();
      return opponent!;
    }
    const [a1] = players as [Person];
    const a2 = await opponentOf(a1);
    const [b1, b2] = players.filter((person) => person !== a1 && person !== a2) as [Person, Person];
    expect(await opponentOf(a2)).toBe(a1);
    expect(await opponentOf(b1)).toBe(b2);
    expect(await opponentOf(b2)).toBe(b1);
    await a1.page.screenshot({ path: test.info().outputPath("social-player-first-game.png"), fullPage: true });

    // "Find me a game" does not end a game made in the last minute, so the first games get their minute.
    await a1.page.waitForTimeout(61_000);

    // a1's game is over and nobody waits: a1 waits at a board for the next one who asks.
    await a1.page.getByRole("button", { name: "Find me a game" }).click();
    await expect(card(a1)).toContainText("Wait here. The next person who wants a game is sent to you.");
    const board = await card(a1).locator(".your-board").innerText();

    // The organizer's map and the big screen name who waits, and where.
    await organizer.goto(nightPath);
    await expect(casual.getByRole("button", { name: new RegExp(`^Board ${board}, ${a1.name} waiting`) })).toBeVisible();
    const screen = await organizer.context().newPage();
    await screen.setViewportSize({ width: 1280, height: 720 });
    await screen.goto(`/nights/${id}/big-screen`);
    await expect(screen.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(screen.getByText("1 game on", { exact: true })).toBeVisible();
    await expect(screen.getByText("1 waiting", { exact: true })).toBeVisible();
    const waits = screen.getByRole("region", { name: "Boards" }).getByRole("listitem").filter({ hasText: a1.name });
    await expect(waits).toHaveText(`Board ${board}${a1.name}wants a game`);
    await screen.screenshot({ path: test.info().outputPath("social-big-screen.png") });

    // b1 asks, and is sent to a1: not back to b2, the one b1 just played.
    await b1.page.getByRole("button", { name: "Find me a game" }).click();
    await expect(card(b1)).toContainText(`${a1.name} is waiting for you there.`);
    await expect(card(b1).locator(".your-board")).toHaveText(board);
    await a1.page.goto("/");
    await expect(card(a1)).toContainText(`${b1.name} is on the way to you.`);

    // The two left over: a2 waits, and b2 is sent to a2.
    await a2.page.getByRole("button", { name: "Find me a game" }).click();
    await expect(card(a2)).toContainText("Wait here.");
    await b2.page.getByRole("button", { name: "Find me a game" }).click();
    await expect(card(b2)).toContainText(`${a2.name} is waiting for you there.`);

    await organizer.goto(nightPath);
    await organizer.getByRole("region", { name: "Close the meetup" }).getByRole("button", { name: "Close the meetup" }).click();
    await organizer.getByRole("alertdialog").getByRole("button", { name: "Close the meetup" }).click();
    await expect(organizer.getByRole("status").filter({ hasText: "Closed. A social meetup has no results and no table" })).toBeVisible();

    // Who played whom: every game of the evening, the two first ones and then the two the app found.
    const both = (one: Person, other: Person) => new RegExp(`${one.name}.*${other.name}|${other.name}.*${one.name}`);
    for (const person of players) {
      await person.page.goto(`/nights/${id}`);
      await expect(person.page.getByRole("status").filter({ hasText: "This meetup is over. Here is who played whom." })).toBeVisible();
      const games = person.page.getByRole("region", { name: "Who played whom" }).getByRole("listitem");
      await expect(games).toHaveCount(4);
      const first = [await games.nth(0).innerText(), await games.nth(1).innerText()].map((text) => text.replace(/\s+/g, " "));
      expect(first.some((text) => both(a1, a2).test(text)), first.join(" / ")).toBe(true);
      expect(first.some((text) => both(b1, b2).test(text)), first.join(" / ")).toBe(true);
      await expect(games.nth(2)).toHaveText(both(a1, b1));
      await expect(games.nth(3)).toHaveText(both(a2, b2));
    }
    await a1.page.screenshot({ path: test.info().outputPath("social-who-played-whom.png"), fullPage: true });

    // The big screen: over, and no table.
    await screen.reload();
    await expect(screen.getByRole("status").filter({ hasText: "This meetup is over. Who played whom is on the meetup's page in the app." })).toBeVisible();
    await expect(screen.getByText("Over", { exact: true })).toBeVisible();
    await expect(screen.getByRole("region", { name: "Boards" })).toHaveCount(0);
    await screen.close();
  });
}
