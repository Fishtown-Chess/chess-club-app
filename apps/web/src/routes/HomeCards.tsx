// What sits above the night on the home screen: the question about the
// last night the player was in, asked once. The night below never waits for it. The club's note,
// "You said, we did", sat here too and was removed.
import { useCallback, useContext, useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "../auth/auth";
import {
  askQuestion,
  cleanLine,
  CHOICE_WORDS,
  CHOICES,
  LINE_MAX,
  TurnTakenError,
  type Choice,
  type FeedbackStore,
  type NightToAsk,
} from "../feedback/feedback";
import { EndOfNightDue } from "../end-of-night/end-of-night";
import { useSettled } from "../lib/useSettled";
import { EndOfNight } from "./EndOfNight";
import { NightOnScreen } from "./night-on-screen";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const ACTION_FAILED = "That didn't go through. Check your connection and try again.";

/**
 * How long a card's buttons wait before they take a tap. A card arrives a moment after the screen
 * does and moves the night down the page, and an answer is one tap that cannot be taken back: a
 * thumb already on its way to "Check in" must not land on "Not great" instead.
 */
export const SETTLE_MS = 600;

const realNow = () => new Date();

/**
 * The question, once per night: three answers, each one tap, or "Skip". Then, the answer already
 * kept, one optional line. Whichever way it ends, the night does not ask again.
 */
function HowWasTonight({
  ask,
  feedback,
  now,
  settleMs,
  started,
  ended,
}: {
  ask: NightToAsk;
  feedback: FeedbackStore;
  now: () => Date;
  settleMs: number;
  /** The answer is kept and the line is on offer: the card must stay until that is done. */
  started: () => void;
  /** The card has said all it has to say. `gone` when it has nothing left to show at all. */
  ended: (gone: boolean) => void;
}) {
  const [step, setStep] = useState<"ask" | "line" | "thanks">("ask");
  const [busy, setBusy] = useState<Choice | "skip" | "line" | null>(null);
  const [failed, setFailed] = useState(false);
  const [line, setLine] = useState("");
  const answerKey = useRef<string | null>(null);
  const settled = useSettled(settleMs);
  // After the answer, the keyboard and a screen reader go to what the card says next. Not into the
  // field: that would open a phone's keyboard for a line most people will not write.
  const next = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (step === "line") next.current?.focus();
  }, [step]);

  const onScreen = useContext(NightOnScreen);
  const question = askQuestion(ask, now(), onScreen);

  async function take(turn: Choice | "skip") {
    if (busy) return;
    setBusy(turn);
    setFailed(false);
    try {
      if (turn === "skip") {
        await feedback.skip(ask.eventId);
        ended(true);
      } else {
        answerKey.current = await feedback.answer(ask.eventId, turn);
        started();
        setStep("line");
      }
    } catch (error) {
      // Answered or skipped on another phone: there is nothing left to ask.
      if (error instanceof TurnTakenError) ended(true);
      else {
        console.error("Could not say how the meetup went", error);
        setFailed(true);
      }
    }
    setBusy(null);
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const text = cleanLine(line);
    // Nothing written: the same as "No, that's all".
    if (text === "" || answerKey.current === null) return finish();
    setBusy("line");
    setFailed(false);
    try {
      await feedback.addLine(answerKey.current, text);
      finish();
    } catch (error) {
      console.error("Could not add the line", error);
      setFailed(true);
    }
    setBusy(null);
  }

  function finish() {
    setStep("thanks");
    ended(false);
  }

  if (step === "thanks") {
    return (
      <section className="club-card" aria-label={question}>
        <p role="status">Thanks. See you at the board.</p>
      </section>
    );
  }
  const problem = failed && (
    <p className="problem" role="alert">
      {ACTION_FAILED}
    </p>
  );
  if (step === "line") {
    return (
      <section className="club-card" aria-label={question}>
        <form onSubmit={(event) => void send(event)}>
          <p tabIndex={-1} ref={next}>
            Thanks.
          </p>
          <label htmlFor="feedback-line">Anything you wish the meetup or the app did?</label>
          <input
            id="feedback-line"
            type="text"
            maxLength={LINE_MAX}
            autoComplete="off"
            enterKeyHint="send"
            value={line}
            onChange={(event) => setLine(event.target.value)}
          />
          <p className="small muted">One line, if you like. Organizers read it without your name.</p>
          {problem}
          <button type="submit" className="button" disabled={busy !== null}>
            {busy === "line" ? "Sending" : "Send"}
          </button>
          <button type="button" className="button button-quiet" disabled={busy !== null} onClick={finish}>
            No, that&apos;s all
          </button>
        </form>
      </section>
    );
  }
  const waiting = busy !== null || !settled;
  return (
    <section className={settled ? "club-card" : "club-card arriving"} aria-labelledby="how-was-tonight">
      <p className="card-question" id="how-was-tonight">
        {question}
      </p>
      <div className="choices" role="group" aria-labelledby="how-was-tonight">
        {CHOICES.map((choice) => (
          <button key={choice} type="button" className="button" disabled={waiting} onClick={() => void take(choice)}>
            {busy === choice ? "Sending" : CHOICE_WORDS[choice]}
          </button>
        ))}
      </div>
      {problem}
      <button type="button" className="button button-quiet" disabled={waiting} onClick={() => void take("skip")}>
        {busy === "skip" ? "Skipping" : "Skip"}
      </button>
      <p className="small muted">Organizers see the answers, not who gave them.</p>
    </section>
  );
}

interface Props {
  /** Null only in a build with no Supabase settings, where nobody can be signed in. */
  feedback: FeedbackStore | null;
  /** The time, for the tests. */
  now?: () => Date;
  /** How long a new card's buttons wait before they take a tap. The tests pass nought. */
  settleMs?: number;
  /** Goes up when the night on the screen has just closed (Home.tsx): the question is due now. */
  lookAgain?: number;
}

/**
 * Use inside RequireSession, above the home screen's night. Reads what to show when the screen
 * opens, when the player comes back to it, which on a phone is how the app is usually opened, and
 * when the night on the screen closes. Not on a timer: a card arriving moves the night down the
 * page. It shows nothing while it reads, and nothing if the read fails: the night is what the
 * screen is for, and the question can wait for the next visit.
 */
export function HomeCards({ feedback, now = realNow, settleMs = SETTLE_MS, lookAgain = 0 }: Props) {
  const { state } = useAuth();
  const userId = state.status === "signed-in" ? state.session.user.id : null;
  // What was read, and for whom: someone else's cards are never shown.
  const [found, setFound] = useState<{ userId: string; ask: NightToAsk | null } | null>(null);
  // Between the answer and the end of the card, a look again must not take the card away: the
  // database no longer has anything to ask, and the player may be halfway through their line.
  const midAnswer = useRef(false);
  // Each look takes the next number; only the newest look's answer is used.
  const newest = useRef(0);
  // The end-of-night card, when Tonight says the player's night is over. It takes the
  // question's place once the question is done with, here or on another visit: never both at once.
  const endOfNight = useContext(EndOfNightDue);
  /** The night whose question was just answered on this screen, line and all: its thanks gives way to the card. */
  const [answered, setAnswered] = useState<string | null>(null);

  const look = useCallback(() => {
    if (!feedback || !userId) return;
    const mine = ++newest.current;
    feedback.loadHome(userId).then(
      ({ ask }) => {
        if (mine !== newest.current) return;
        setFound((before) => ({ userId, ask: midAnswer.current && before?.userId === userId ? before.ask : ask }));
      },
      (error: unknown) => console.error("Could not load the home screen's cards", error),
    );
  }, [feedback, userId]);

  useEffect(() => {
    look();
    const again = () => {
      if (document.visibilityState === "visible") look();
    };
    document.addEventListener("visibilitychange", again);
    const stop = feedback?.onChange?.(look);
    return () => {
      document.removeEventListener("visibilitychange", again);
      stop?.();
      // A look still in flight belongs to a screen that has gone, or to someone else.
      newest.current += 1;
      midAnswer.current = false;
    };
  }, [look, feedback]);

  // The night on the screen has just closed: whoever played it is asked now.
  const lookedFor = useRef(lookAgain);
  useEffect(() => {
    if (lookedFor.current === lookAgain) return;
    lookedFor.current = lookAgain;
    look();
  }, [lookAgain, look]);

  if (!feedback || !userId || found?.userId !== userId) return null;
  const { ask } = found;
  const askNow = ask && !(endOfNight && answered === ask.eventId) ? ask : null;
  const thanks = ask && !askNow && (
    <section className="club-card">
      <p role="status">Thanks. See you at the board.</p>
    </section>
  );
  const endCard = !askNow && endOfNight && (
    <EndOfNight
      key={endOfNight.tonight.night.id}
      events={endOfNight.events}
      tonight={endOfNight.tonight}
      userId={userId}
      fallback={thanks}
      nextBelow={endOfNight.nextBelow ?? false}
    />
  );
  if (!askNow && !endCard) return null;
  /**
   * A look that set off before a tap was written still says what was true before it: a night to
   * ask about that has just been answered. Its answer is dropped.
   */
  const dropLooksInFlight = () => {
    newest.current += 1;
  };

  return (
    <div className="home-cards">
      {endCard}
      {askNow && (
        <HowWasTonight
          key={askNow.eventId}
          ask={askNow}
          feedback={feedback}
          now={now}
          settleMs={settleMs}
          started={() => {
            midAnswer.current = true;
            dropLooksInFlight();
          }}
          ended={(gone) => {
            midAnswer.current = false;
            dropLooksInFlight();
            if (!gone) setAnswered(askNow.eventId);
            if (gone) setFound((before) => (before && before.ask?.eventId === askNow.eventId ? { ...before, ask: null } : before));
          }}
        />
      )}
    </div>
  );
}
