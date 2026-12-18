import { countChoices, TurnTakenError } from "../feedback/feedback";
import { demoBackend } from "./demo";
import { DEMO_NIGHT_ID, DEMO_PAST_NIGHT_ID } from "./demo-night";
import { PEOPLE } from "./personas";
import { playPastNightsFirst } from "./past-nights-first";

playPastNightsFirst();

function fakeStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    items,
  };
}

/** No pauses: the tests are not looking at "Sending" on a button. */
const demoOn = (storage = fakeStorage()) => ({ ...demoBackend(storage, 0), storage });

const ELLIE = PEOPLE.player.id;
const PRIYA = PEOPLE.organizer.id;
// The season's third night, a week before tonight's: Ellie played it, Priya and Marcus did not.
const NIGHT_3 = "c0000000-0000-4000-8000-000000000004";

describe("the demo's feedback", () => {
  describe("for a player", () => {
    it("asks someone who played last week's night about it, and has no note from the club", async () => {
      const { demo, feedback } = demoOn();
      demo.signInAs("player");
      // Tonight's check-in has not opened yet: last week's night is still the one to ask about.
      demo.setNight("before");
      const home = await feedback!.loadHome(ELLIE);
      expect(home).toEqual({ ask: expect.objectContaining({ eventId: NIGHT_3, name: "Swiss night 3" }) as unknown });
    });

    it("does not ask someone who did not play it", async () => {
      const { demo, feedback } = demoOn();
      demo.signInAs("organizer");
      const home = await feedback!.loadHome(PRIYA);
      expect(home.ask).toBeNull();
    });

    // The asking stops when check-in opens for the next night, not at its start.
    it("stops asking about last week's night once tonight's check-in has opened", async () => {
      const { demo, feedback } = demoOn();
      demo.signInAs("player");
      // Check-in not open yet: still asked.
      demo.setNight("before");
      await expect(feedback!.loadHome(ELLIE)).resolves.toMatchObject({ ask: { eventId: NIGHT_3 } });
      // Check-in open, the night still to start: no longer asked, so nothing sits under "Check in".
      demo.setNight("open");
      await expect(feedback!.loadHome(ELLIE)).resolves.toMatchObject({ ask: null });
      // "Check-in closed": tonight's night started between a quarter and half an hour ago.
      demo.setNight("closed");
      await expect(feedback!.loadHome(ELLIE)).resolves.toMatchObject({ ask: null });
      // No night planned: last week's is still the latest.
      demo.setNight("none");
      await expect(feedback!.loadHome(ELLIE)).resolves.toMatchObject({ ask: { eventId: NIGHT_3 } });
    });

    it("takes one answer, then a line, and does not ask again", async () => {
      const { demo, feedback } = demoOn();
      demo.signInAs("player");
      const key = await feedback!.answer(NIGHT_3, "not_great");
      await feedback!.addLine(key, "  Round 2 was paired\n while I was at the bar. ");
      await expect(feedback!.loadHome(ELLIE)).resolves.toMatchObject({ ask: null });
      await expect(feedback!.answer(NIGHT_3, "great")).rejects.toBeInstanceOf(TurnTakenError);
      await expect(feedback!.skip(NIGHT_3)).rejects.toBeInstanceOf(TurnTakenError);
      // The line goes on once.
      await expect(feedback!.addLine(key, "And another thing.")).rejects.toThrow("No answer is waiting");

      demo.signInAs("organizer");
      const [night3] = await feedback!.loadAnswers();
      expect(night3!.answers).toContainEqual({ choice: "not_great", comment: "Round 2 was paired while I was at the bar." });
    });

    it("skips, and does not ask again, and stores no answer", async () => {
      const { demo, feedback } = demoOn();
      demo.signInAs("organizer");
      const before = (await feedback!.loadAnswers())[0]!.answers.length;
      demo.signInAs("player");
      await feedback!.skip(NIGHT_3);
      await expect(feedback!.loadHome(ELLIE)).resolves.toMatchObject({ ask: null });
      await expect(feedback!.answer(NIGHT_3, "great")).rejects.toBeInstanceOf(TurnTakenError);
      demo.signInAs("organizer");
      expect((await feedback!.loadAnswers())[0]!.answers).toHaveLength(before);
    });

    it("refuses an answer for a night the viewer did not play, or one that is not closed", async () => {
      const { demo, feedback } = demoOn();
      demo.signInAs("organizer");
      await expect(feedback!.answer(NIGHT_3, "great")).rejects.toThrow("Only someone who played");
      await expect(feedback!.answer(DEMO_NIGHT_ID, "great")).rejects.toThrow("Only someone who played");
      demo.signInAs(null);
      await expect(feedback!.skip(NIGHT_3)).rejects.toThrow("Sign in");
    });

    it("refuses an empty line and one that is too long", async () => {
      const { demo, feedback } = demoOn();
      demo.signInAs("player");
      const key = await feedback!.answer(NIGHT_3, "fine");
      await expect(feedback!.addLine(key, "   ")).rejects.toThrow("1 to 200");
      await expect(feedback!.addLine(key, "x".repeat(201))).rejects.toThrow("1 to 200");
    });

    it("asks about tonight's night once an organizer closes it, whoever played", async () => {
      const { demo, feedback } = demoOn();
      // Priya is in the room tonight, and did not play last week's.
      demo.signInAs("organizer");
      demo.pairNextRound();
      demo.playRoundOut();
      await expect(feedback!.loadHome(PRIYA)).resolves.toMatchObject({ ask: null });
      demo.closeNight();
      await expect(feedback!.loadHome(PRIYA)).resolves.toMatchObject({ ask: { eventId: DEMO_NIGHT_ID, name: "Swiss night 4" } });
      // Ellie was not in the room: last week's stopped asking her when tonight's closed.
      await expect(feedback!.loadHome(ELLIE)).resolves.toMatchObject({ ask: null });

      const key = await feedback!.answer(DEMO_NIGHT_ID, "great");
      await feedback!.addLine(key, "Good room tonight.");
      const [tonight] = await feedback!.loadAnswers();
      expect(tonight).toMatchObject({ night: { id: DEMO_NIGHT_ID }, played: 5, answers: [{ choice: "great", comment: "Good room tonight." }] });
    });

    it("forgets what was said about tonight's night when the evening starts afresh", async () => {
      const { demo, feedback } = demoOn();
      demo.signInAs("organizer");
      demo.pairNextRound();
      demo.playRoundOut();
      demo.closeNight();
      await feedback!.answer(DEMO_NIGHT_ID, "great");
      demo.setNight("open");
      expect((await feedback!.loadAnswers()).map((night) => night.night.id)).not.toContain(DEMO_NIGHT_ID);
      demo.pairNextRound();
      demo.playRoundOut();
      demo.closeNight();
      const [tonight] = await feedback!.loadAnswers();
      expect(tonight).toMatchObject({ night: { id: DEMO_NIGHT_ID }, answers: [] });
      // And the turn is theirs again.
      await expect(feedback!.loadHome(PRIYA)).resolves.toMatchObject({ ask: { eventId: DEMO_NIGHT_ID } });
    });

    it("tells the home screen to look again when the night changes", () => {
      const { demo, feedback } = demoOn();
      const listener = vi.fn();
      const stop = feedback!.onChange!(listener);
      demo.pairNextRound();
      expect(listener).toHaveBeenCalled();
      stop();
      listener.mockClear();
      demo.playRoundOut();
      expect(listener).not.toHaveBeenCalled();
    });

    it("keeps what the viewer did when the tab is loaded again", async () => {
      const first = demoOn();
      first.demo.signInAs("player");
      await first.feedback!.skip(NIGHT_3);
      const again = demoOn(first.storage);
      await expect(again.feedback!.loadHome(ELLIE)).resolves.toEqual({ ask: null });
    });

    it("starts again from leftovers it cannot read", async () => {
      const { demo, feedback } = demoOn(fakeStorage({ "fscc-demo-feedback": "not json" }));
      demo.signInAs("player");
      demo.setNight("before");
      await expect(feedback!.loadHome(ELLIE)).resolves.toMatchObject({ ask: { eventId: NIGHT_3 } });
    });
  });

  describe("for an organizer", () => {
    it("carries made-up answers for the season's three past nights, newest first, with no name on any", async () => {
      const { demo, feedback } = demoOn();
      demo.signInAs("organizer");
      const nights = await feedback!.loadAnswers();
      expect(nights.map((night) => [night.night.name, night.played, night.answers.length])).toEqual([
        ["Swiss night 3", 32, 15],
        ["Swiss night 2", 28, 13],
        ["Swiss night 1", 30, 17],
      ]);
      expect(nights.at(-1)!.night.id).toBe(DEMO_PAST_NIGHT_ID);
      expect(countChoices(nights[0]!.answers)).toEqual({ great: 9, fine: 4, not_great: 2 });
      for (const night of nights) {
        for (const answer of night.answers) expect(Object.keys(answer).sort()).toEqual(["choice", "comment"]);
      }
    });

    it("refuses a player the answers, as the policies do", async () => {
      const { demo, feedback } = demoOn();
      demo.signInAs("player");
      await expect(feedback!.loadAnswers()).rejects.toThrow("Only an organizer or an admin");
    });

  });
});
