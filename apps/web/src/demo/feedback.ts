// What players say about a night, in the demo: made-up answers for the season's past nights,
// and the database's rules for who may answer and read. What the viewer does on top is kept in the
// tab, under a key of its own. The club's note back is gone from the app.
import { NIGHTS_READ, TurnTakenError, cleanLine, LINE_MAX, type Answer, type Choice, type FeedbackStore, type NightAnswers } from "../feedback/feedback";
import { DEMO_NIGHT_ID, DEMO_PAST_NIGHT_ID, demoPastNights } from "./demo-night";
import type { DemoStorage, DemoStore } from "./store";
import type { DemoTonight } from "./tonight";

const say = (choice: Choice, comment: string | null = null): Answer => ({ choice, comment });
const times = (count: number, choice: Choice): Answer[] => Array.from({ length: count }, () => say(choice));

// What the made-up room said about each past night. Not everyone answers, and most add no line.
const SAID: Record<string, Answer[]> = {
  [DEMO_PAST_NIGHT_ID]: [
    say("great", "First time here. Someone found me a board before I had my coat off."),
    say("great", "Five rounds is the right number."),
    ...times(8, "great"),
    say("fine", "Round 4 started late."),
    say("fine", "The app could say which table board 7 is."),
    ...times(3, "fine"),
    say("not_great", "Too loud by the bar to hear my clock."),
    say("not_great"),
  ],
  "c0000000-0000-4000-8000-000000000003": [
    say("great", "Lost four in a row and still had a good time."),
    ...times(7, "great"),
    say("fine", "It took me a while to find my board."),
    say("fine", "I'd like to see who I played last week."),
    ...times(2, "fine"),
    say("not_great"),
  ],
  "c0000000-0000-4000-8000-000000000004": [
    say("great", "Seeing my past games helped."),
    ...times(8, "great"),
    say("fine", "Could check-in open earlier? I come straight from work."),
    say("fine", "More clocks."),
    ...times(2, "fine"),
    say("not_great", "Pairings took a while to show up on my phone."),
    say("not_great"),
  ],
};

/** What the demo keeps about feedback, on top of what is made up. */
interface Kept {
  /** The nights each person the demo has been looked at as has answered or skipped. */
  done: Partial<Record<string, string[]>>;
  /** The answers given in this tab, each with the key that adds its line. */
  given: { eventId: string; key: string; choice: Choice; comment: string | null }[];
}

const KEY = "fscc-demo-feedback";
const fresh = (): Kept => ({ done: {}, given: [] });

export function demoFeedback(store: DemoStore, tonight: DemoTonight, storage: DemoStorage): FeedbackStore {
  const { pause, delayMs } = store;
  let kept: Kept = fresh();
  try {
    kept = { ...fresh(), ...(JSON.parse(storage.getItem(KEY) ?? "{}") as Partial<Kept>) };
  } catch {
    // Unreadable leftovers from an older demo: start again.
  }
  function keep(next: Partial<Kept>) {
    kept = { ...kept, ...next };
    storage.setItem(KEY, JSON.stringify(kept));
  }

  /** Tonight's night, once an organizer has closed it, and who played it. */
  function closedTonight(now: Date) {
    const night = tonight.demoNightNow(now);
    const results = store.state.closedResults;
    if (!night || !results) return null;
    // A social meetup has no results: whoever was given a board there played it.
    const players =
      night.format === "casual"
        ? [...new Set(store.state.rounds.flatMap((round) => round.boards.flatMap((board) => (board.black ? [board.white, board.black] : []))))]
        : results.map((result) => result.userId);
    return { night: store.asSeen(night), players };
  }

  /**
   * Every closed night, newest first, with who played it. Moving the night with the demo bar starts
   * the evening afresh, so whatever was said about the old one goes with it.
   */
  function closedNights(now: Date) {
    const own = closedTonight(now);
    if (!own && (kept.given.some((answer) => answer.eventId === DEMO_NIGHT_ID) || Object.values(kept.done).some((nights) => nights?.includes(DEMO_NIGHT_ID)))) {
      keep({
        given: kept.given.filter((answer) => answer.eventId !== DEMO_NIGHT_ID),
        done: Object.fromEntries(Object.entries(kept.done).map(([userId, nights]) => [userId, (nights ?? []).filter((id) => id !== DEMO_NIGHT_ID)])),
      });
    }
    const past = demoPastNights(now)
      .map(({ night, results }) => ({ night, players: results.map((result) => result.id) }))
      .reverse();
    return [...(own ? [own] : []), ...past];
  }

  /**
   * Whether a later night's check-in has opened, or it has started: then the night before stops
   * asking, as in the database.
   */
  function laterNightHasOpened(startsAt: string, now: Date) {
    const own = tonight.demoNightNow(now);
    const nights = [...(own && own.status === "open" ? [own] : []), ...store.state.madeNights.filter((night) => night.status === "open")];
    return nights.some((night) => night.startsAt > startsAt && Math.min(Date.parse(night.checkinOpensAt), Date.parse(night.startsAt)) <= now.getTime());
  }

  const doneBy = (userId: string) => kept.done[userId] ?? [];

  /** The viewer's one turn for a night, by the database's rule: they played it, it is closed, and only once. */
  function takeTurn(eventId: string) {
    const viewer = store.viewerId();
    if (!viewer) throw new Error("Sign in to say how a night went.");
    const night = closedNights(new Date()).find((candidate) => candidate.night.id === eventId);
    if (!night || !night.players.includes(viewer)) throw new Error("Only someone who played a night that has closed can say how it went.");
    if (doneBy(viewer).includes(eventId)) throw new TurnTakenError();
    keep({ done: { ...kept.done, [viewer]: [...doneBy(viewer), eventId] } });
  }

  /** Like the policies: only an organizer or an admin reads the answers. */
  function staffOnly() {
    if (!store.viewerCanOrganize()) throw new Error("Only an organizer or an admin can do this.");
  }

  return {
    async loadHome(userId) {
      await pause(delayMs / 2);
      const now = new Date();
      // The latest closed night, if this person played it, has not had their turn, and no later night's check-in has opened.
      const [latest] = closedNights(now);
      const due =
        latest && latest.players.includes(userId) && !doneBy(userId).includes(latest.night.id) && !laterNightHasOpened(latest.night.startsAt, now)
          ? latest.night
          : null;
      return { ask: due ? { eventId: due.id, name: due.name, startsAt: due.startsAt } : null };
    },
    async answer(eventId, choice) {
      await pause(delayMs);
      takeTurn(eventId);
      const key = `demo-answer-${kept.given.length + 1}`;
      keep({ given: [...kept.given, { eventId, key, choice, comment: null }] });
      return key;
    },
    async addLine(answerKey, line) {
      await pause(delayMs);
      const text = cleanLine(line);
      if (text === "" || text.length > LINE_MAX) throw new Error(`The line is 1 to ${LINE_MAX} characters.`);
      if (!kept.given.some((answer) => answer.key === answerKey && answer.comment === null)) throw new Error("No answer is waiting for a line.");
      keep({ given: kept.given.map((answer) => (answer.key === answerKey ? { ...answer, comment: text } : answer)) });
    },
    async skip(eventId) {
      await pause(delayMs);
      takeTurn(eventId);
    },
    async loadAnswers() {
      await pause(delayMs / 2);
      staffOnly();
      return closedNights(new Date())
        .slice(0, NIGHTS_READ)
        .map(
          ({ night, players }): NightAnswers => ({
            night: { id: night.id, name: night.name, startsAt: night.startsAt },
            played: players.length,
            answers: [
              ...(SAID[night.id] ?? []),
              ...kept.given.filter((answer) => answer.eventId === night.id).map(({ choice, comment }) => ({ choice, comment })),
            ],
          }),
        );
    },
    onChange(listener) {
      store.nightListeners.add(listener);
      return () => store.nightListeners.delete(listener);
    },
  };
}
