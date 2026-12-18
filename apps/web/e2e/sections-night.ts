import { expect as baseExpect, test, type Page } from "@playwright/test";
import { openMore } from "./signing-in";
import { type SmallRoom } from "./small-room";

// A night in two rating sections. Not a test file of its own: rehearsal.e2e.ts
// calls sectionsNight() after the requested byes' night, with that night's organizer and five of its
// players, who are signed in on their own phones, for the reasons small-room.ts gives.
//
// The organizer makes a night in two sections. Five players check in; the organizer reads their
// club ratings off the check-in list and moves the split to the second highest, so two (or more, if
// level) are Open and the rest under it. The page says the split and who is in each section, and
// names each one's bye. Round 1 is paired: each section's boards are listed under its name, and
// never cross the line. Each player's Tonight says their section. White reports a win on every
// board, the organizer closes the night, and the past night's page has a final table for each
// section, each with a first place. Before that, since each section moves on its own
// and the last result of a round pairs the next, each
// section's round 2 is paired by its own last report, and the organizer takes each back on its own.

const expect = baseExpect.configure({ timeout: 20_000 });

export function sectionsNight(room: () => Omit<SmallRoom, "players"> & { players: { name: string; page: Page }[] }) {
  test("a night in two rating sections: split, paired and closed section by section", async () => {
    test.setTimeout(360_000);
    const { organizer, players, season, stamp, today, startsAt } = room();
    expect(players).toHaveLength(5);
    const night = `Sections night ${stamp}`;
    await organizer.goto("/organize");
    await organizer.getByRole("link", { name: "New meetup" }).click();
    await organizer.getByLabel("Name").fill(night);
    await organizer.getByLabel("Season").selectOption({ label: season });
    await organizer.getByLabel("Date").fill(today);
    await organizer.getByLabel("Starts", { exact: true }).fill(startsAt);
    await organizer.getByLabel("Check-in opens").fill("00:00");
    await organizer.getByLabel("Check-in closes").fill("23:59");
    await organizer.getByLabel("Venue", { exact: true }).fill("The back room");
    await organizer.getByLabel("Rounds").fill("2");
    await organizer.getByLabel("Minutes", { exact: true }).fill("10");
    await organizer.getByLabel("+ sec").fill("0");
    // One section is the default; two offer the split, 1000 to start with.
    await expect(organizer.getByRole("radio", { name: "One section" })).toBeChecked();
    await organizer.getByRole("radio", { name: "Two, split at a club rating" }).check();
    await expect(organizer.getByRole("textbox", { name: "Split at" })).toHaveValue("1000");
    await expect(organizer.getByText("Club rating 1000 and up play in Open, everyone else in Under 1000")).toBeVisible();
    await organizer.getByRole("button", { name: "Save as draft" }).click();
    await expect(organizer.getByRole("heading", { name: night })).toBeVisible();
    const nightPath = new URL(organizer.url()).pathname;
    await expect(organizer.getByText("Two sections today, by club rating: Open for 1000 and up, Under 1000 for everyone else.")).toBeVisible();
    await organizer.getByRole("button", { name: "Open it" }).click();
    await expect(organizer.getByRole("status").filter({ hasText: "Open. Players see it on the Meetup screen." })).toBeVisible();

    for (const person of players) {
      await person.page.goto("/");
      await expect(person.page.getByRole("heading", { name: night })).toBeVisible();
      await person.page.getByRole("button", { name: "Check in", exact: true }).click();
      await expect(person.page.getByRole("status").filter({ hasText: "You're checked in." })).toBeVisible();
      await expect(person.page.getByText("You're placed in a section by your club rating when you're first paired.")).toBeVisible();
    }

    // The club ratings as the check-in list shows them, "Ada Quill (1512)".
    await organizer.goto(nightPath);
    await expect(organizer.getByRole("heading", { name: night })).toBeVisible();
    const here = organizer.getByRole("region", { name: /^Here/ });
    const ratings = new Map<string, number>();
    for (const person of players) {
      const text = await here.getByRole("listitem").filter({ hasText: person.name }).first().innerText();
      const rating = /\((\d+)\)/.exec(text);
      expect(rating, `${person.name}'s rating on the check-in list: ${text}`).not.toBeNull();
      ratings.set(person.name, Number(rating![1]));
    }
    const split = [...ratings.values()].sort((a, b) => b - a)[1]!;
    const sectionOf = (name: string) => (ratings.get(name)! >= split ? "Open" : `Under ${split}`);
    const open = players.filter((person) => sectionOf(person.name) === "Open");
    const under = players.filter((person) => sectionOf(person.name) !== "Open");
    expect(under.length, "the split leaves two or more under it").toBeGreaterThanOrEqual(2);

    // The split moves freely before round 1.
    await organizer.goto(`${nightPath}/edit`);
    await expect(organizer.getByRole("radio", { name: "Two, split at a club rating" })).toBeChecked();
    await organizer.getByRole("textbox", { name: "Split at" }).fill(String(split));
    await organizer.getByRole("button", { name: "Save", exact: true }).click();
    await expect(organizer.getByRole("heading", { name: night })).toBeVisible();
    await expect(organizer.getByText(`Open for ${split} and up, Under ${split} for everyone else.`, { exact: false })).toBeVisible();

    // Before the tap: who is in each section, and each one's bye when it is odd.
    await organizer.reload();
    await openMore(organizer);
    let rounds = organizer.getByRole("region", { name: "Rounds" });
    await expect(rounds).toContainText(`Open: ${open.length} checked in.`);
    await expect(rounds).toContainText(`Under ${split}: ${under.length} checked in.`);
    const odd = [open, under].filter((part) => part.length % 2 === 1).length;
    await expect(rounds.getByText(/sits out with its bye\.$/)).toHaveCount(odd);
    await rounds.getByRole("button", { name: "Pair round 1" }).click();
    await expect(organizer.getByRole("heading", { name: "Open, round 1, all boards" })).toBeVisible();
    await expect(organizer.getByRole("heading", { name: `Under ${split}, round 1, all boards` })).toBeVisible();

    // The boards, section by section under their names (the page is read again before a tap).
    await organizer.reload();
    rounds = organizer.getByRole("region", { name: "Rounds" });
    const openBoards = rounds.getByRole("region", { name: "Round 1, Open" });
    const underBoards = rounds.getByRole("region", { name: `Round 1, Under ${split}` });
    for (const person of open) await expect(openBoards).toContainText(person.name);
    for (const person of under) {
      await expect(underBoards).toContainText(person.name);
      await expect(openBoards).not.toContainText(person.name);
    }
    await organizer.screenshot({ path: test.info().outputPath("sections-organizer-round-1.png"), fullPage: true });

    // Each player's phone says their section, and every White reports a win. Who is White is read
    // first, while every phone is on round 1: a section's last report pairs its round 2 at once,
    // and the card is then that round's.
    const whites: typeof players = [];
    for (const person of players) {
      await person.page.goto("/");
      await expect(person.page.getByText(`You're playing in ${sectionOf(person.name)} today.`)).toBeVisible();
      const card = person.page.getByRole("status", { name: "Your game" });
      await expect(card).toBeVisible();
      const win = person.page.getByRole("button", { name: "I won", exact: true });
      if ((await card.innerText()).includes("You have White.") && (await win.count()) > 0) whites.push(person);
    }
    for (const person of whites) {
      await person.page.goto("/");
      const card = person.page.getByRole("status", { name: "Your game" });
      const before = await card.innerText();
      await person.page.getByRole("button", { name: "I won", exact: true }).click();
      await person.page.getByRole("button", { name: "Report it" }).click();
      await expect.poll(async () => (await card.innerText()) !== before).toBe(true);
    }
    await players[0]!.page.screenshot({ path: test.info().outputPath("sections-player-round-1.png"), fullPage: true });

    // Each section moves on its own: its last report paired its round 2, and each is
    // taken back on its own, which pairs nothing by itself.
    await organizer.goto(nightPath);
    await expect(organizer.getByRole("heading", { name: night })).toBeVisible();
    await openMore(organizer);
    rounds = organizer.getByRole("region", { name: "Rounds" });
    await expect(rounds.getByRole("heading", { name: "Open, round 2, all boards" })).toBeVisible();
    await expect(rounds.getByRole("heading", { name: `Under ${split}, round 2, all boards` })).toBeVisible();
    for (const label of ["Open", `Under ${split}`]) {
      const part = rounds.getByRole("region", { name: label, exact: true });
      await part.getByRole("button", { name: "Undo the pairing, for a late arrival" }).click();
      await part.getByRole("button", { name: "Yes, undo the pairing" }).click();
      await expect(rounds.getByRole("button", { name: `Pair ${label} round 2` })).toBeVisible();
    }

    // Closed after round 1, as a night can be: a final table for each section.
    await organizer.goto(nightPath);
    await expect(organizer.getByRole("heading", { name: night })).toBeVisible();
    await expect(organizer.getByRole("region", { name: "Rounds" })).toBeAttached();
    await openMore(organizer);
    await organizer.getByRole("region", { name: "Close the meetup" }).getByRole("button", { name: "Close the meetup" }).click();
    await organizer.getByRole("alertdialog").getByRole("button", { name: "Close the meetup" }).click();
    await expect(organizer.getByRole("status").filter({ hasText: /^Closed after/ })).toBeVisible();
    await organizer.getByRole("link", { name: "See the final table" }).click();
    await expect(organizer.getByRole("heading", { name: night })).toBeVisible();
    const openTable = organizer.getByRole("region", { name: "Final table · Open" });
    const underTable = organizer.getByRole("region", { name: `Final table · Under ${split}` });
    for (const person of open) await expect(openTable).toContainText(person.name);
    for (const person of under) await expect(underTable).toContainText(person.name);
    await expect(openTable.locator("td.place").first()).toHaveText(/^1/);
    await expect(underTable.locator("td.place").first()).toHaveText(/^1/);
    await organizer.screenshot({ path: test.info().outputPath("sections-final-tables.png"), fullPage: true });
  });
}
