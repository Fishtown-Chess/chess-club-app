import { Link } from "react-router";
import { FoldRow } from "../lib/FoldRow";
import { findsGamesOn } from "../lib/switched-on";
import { ClubPages } from "../terms/ClubPages";

/** A competitive (Swiss) night, step by step. Checking in is how the app knows to pair you. */
const COMPETITIVE_STEPS = [
  "Sign up here.",
  "Show up at the venue and check in on your phone.",
  "Your pairing and the color you play show up on your phone.",
  "Shake hands.",
  "Play.",
  "Report your result.",
  "Next round. Repeat until there isn't one.",
  "Go home with season points, a club rating that moved one way or the other, and possibly bragging rights with friends and family.",
];

/** What a casual night's steps add where the app can keep finding games: only a build with the meetup rooms, or the demo. */
const FINDING_STEPS = [
  "Nobody free? Tap Find me a game. The app sends you to someone who's waiting, or gives you a board to wait at, or a place in line for the next one free.",
  "Heading home? Tap I'm leaving, so the app stops finding you games.",
];

/** A casual night: one game set to start, then whoever's free, or whoever the app finds. */
const CASUAL_STEPS = [
  "Sign up here.",
  "Show up and check in on your phone.",
  "Your first game is set for you, just so everyone starts somewhere. Call it home base.",
  "After that, play whoever's free, at whichever board opens up.",
  "Nobody free? Tap Find me a game. The app sends you to someone who's waiting, or gives you a board to wait at, or a place in line for the next one free.",
  "Ideally the winner stays at the board. Then again, a rematch is always motivating.",
  "Heading home? Tap I'm leaving, so the app stops finding you games.",
  "Nothing is rated. Your rating gets the night off.",
];

/** The two kinds of meetup, each with its steps. The app's words for them are "league" and "social"; the ids are older. */
const nightKinds = () =>
  [
    { id: "how-competitive", heading: "A league meetup", steps: COMPETITIVE_STEPS },
    { id: "how-casual", heading: "A social meetup", steps: findsGamesOn() ? CASUAL_STEPS : CASUAL_STEPS.filter((step) => !FINDING_STEPS.includes(step)) },
  ] as const;

/** One kind's steps. Numbered in CSS; the role keeps it a list in Safari, which drops it with the list style. */
function StepList({ steps }: { steps: readonly string[] }) {
  return (
    <ol className="landing-steps" role="list">
      {steps.map((step) => (
        <li key={step}>{step}</li>
      ))}
    </ol>
  );
}

/** What the page and the fold both say: the line that there are two kinds, then each kind's steps. */
function HowANightWorks() {
  return (
    <>
      <p>Two kinds of meetup. Each one says which it is.</p>
      {nightKinds().map(({ id, heading, steps }) => (
        <section key={id} className="landing-section" aria-labelledby={id}>
          <h2 className="label" id={id}>
            {heading}
          </h2>
          <StepList steps={steps} />
        </section>
      ))}
    </>
  );
}

/** For Questions people ask: a question row for each kind of meetup, its steps the answer. */
export function HowANightWorksQuestions() {
  return (
    <section aria-labelledby="faq-how">
      <h2 className="label" id="faq-how">
        How a meetup works
      </h2>
      {nightKinds().map(({ id, heading, steps }) => (
        <details key={id} className="earlier faq-question">
          <summary className="label">{heading}</summary>
          <StepList steps={steps} />
        </details>
      ))}
    </section>
  );
}

/**
 * "How a night works" as a row that opens where it is: on the homepage, and under the
 * meetups on a signed-in player's Meetup screen.
 */
export function HowANightWorksRow() {
  return (
    <FoldRow name="How a meetup works" detail="League or social, step by step.">
      <HowANightWorks />
    </FoldRow>
  );
}

/**
 * How a night works: both kinds of meetup, step by step. Readable signed in or out. Nothing
 * in the app leads here since the words went where the rows were; the address still opens.
 */
export function HowItWorks() {
  return (
    <article className="privacy landing-page">
      <h1>How a meetup works</h1>
      <HowANightWorks />
      <Link className="button button-primary" to="/">
        See the next meetups
      </Link>
      <ClubPages />
    </article>
  );
}
