// A season's trophies and awards on its page: the reveal and the three standing together, the four
// awards under them, and, for an organizer of the season's league once it is over, "Award the
// trophies", which asks first in a sheet (rule 5) that lists the trophies and the awards. Who gets which is the database's.
import { useCallback, useId, useMemo, useState } from "react";
import { useAuth } from "../auth/auth";
import { canOrganize, isAdmin } from "../auth/roles";
import type { SeasonTable } from "../events/season";
import { runsLeague, whatIRun, type LeagueStore, type WhatIRun } from "../leagues/leagues";
import { Sheet } from "../lib/Sheet";
import { useAnswer } from "../lib/useAnswer";
import {
  AwardRefused,
  awardOffered,
  awardsByKind,
  awardsToConfirm,
  deviceStorage,
  hasWatched,
  HOW_THE_AWARDS_WORK,
  inOrder,
  metalOf,
  METAL_WORDS,
  motionAllowed,
  ptsOf,
  REFUSAL_WORDS,
  rememberWatched,
  type SeasonAward,
  type SeasonHonours as Honours,
  type Trophy as TrophyRow,
  type TrophyStore,
} from "../trophies/trophies";
import { Trophy } from "./Trophy";
import { TrophyReveal } from "./TrophyReveal";
import { HowThisTableWorks } from "./YourPlace";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const ACTION_FAILED = "That didn't go through. Check your connection and try again.";

const RUNS_NOTHING: WhatIRun = { admin: false, leagueIds: [] };

interface Props {
  /** Null in a build with no backend. */
  trophies: TrophyStore | null;
  leagues: LeagueStore | null;
  table: SeasonTable;
  now: () => Date;
  /** Where watched reveals are remembered. Left out, the device's own storage. */
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
  /** Whether the reveal may move. Left out, the browser's reduced-motion setting decides. */
  motion?: boolean;
}

/**
 * Use on the season's page, above its table. Shows nothing until it has read, and nothing for a
 * season with no trophies and none to award.
 */
export function SeasonHonours({ trophies, leagues, table, now, storage, motion }: Props) {
  const { state } = useAuth();
  const session = state.status === "signed-in" ? state.session : null;
  const seasonId = table.season.id;
  // Goes up when the trophies are awarded on this screen: the season's honours are read again.
  const [awarded, setAwarded] = useState(0);
  const ask = useMemo(() => (trophies ? () => trophies.loadHonours(seasonId) : null), [trophies, seasonId]);
  const honours = useAnswer<Honours | null>(ask, null, "Could not load the season's trophies", awarded);
  // Only someone who could run a league is asked what they run.
  const userId = session?.user.id ?? null;
  const staff = session !== null && canOrganize(session.roles);
  const admin = session !== null && isAdmin(session.roles);
  const askRuns = useMemo(() => (staff && userId ? () => whatIRun(leagues, { userId, admin }) : null), [leagues, staff, userId, admin]);
  const runs = useAnswer<WhatIRun>(askRuns, RUNS_NOTHING, "Could not tell which leagues the organizer runs");

  const kept = useMemo(() => (storage === undefined ? deviceStorage() : storage), [storage]);
  const moves = useMemo(() => motion ?? motionAllowed(), [motion]);
  // Read once for this season: watching it on this screen must not change what this visit plays.
  const play = useMemo(() => !hasWatched(kept, seasonId), [kept, seasonId]);
  const onWatched = useCallback(() => rememberWatched(kept, seasonId), [kept, seasonId]);
  const trophiesId = useId();
  const awardsId = useId();

  if (!trophies || !session || honours === null) return null;
  if (honours.awardedAt === null) {
    return awardOffered(table, honours, runsLeague(runs, table.season.leagueId), now()) ? (
      <AwardTheTrophies trophies={trophies} table={table} done={() => setAwarded((count) => count + 1)} />
    ) : null;
  }
  // A member the database gives no trophy rows to sees none: there is nothing to show them.
  if (honours.trophies.length === 0) return null;
  const awards = awardsByKind(honours.awards);
  return (
    <>
      <section className="honours" aria-labelledby={trophiesId}>
        <h2 className="label" id={trophiesId}>
          Trophies
        </h2>
        <TrophyReveal key={honours.awardedAt} trophies={honours.trophies} play={play} motion={moves} onWatched={onWatched} />
      </section>
      {awards.length > 0 && (
        <section className="honours season-awards" aria-labelledby={awardsId}>
          <h2 className="label" id={awardsId}>
            Season awards
          </h2>
          <dl className="award-list">
            {awards.map(({ kind, title, lines }) => (
              <div key={kind} className="award">
                <dt>{title}</dt>
                {lines.map((line) => (
                  <dd key={line}>{line}</dd>
                ))}
              </div>
            ))}
          </dl>
          <HowThisTableWorks summary="How the awards work">
            {HOW_THE_AWARDS_WORK.map((line) => (
              <p key={line} className="muted">
                {line}
              </p>
            ))}
          </HowThisTableWorks>
        </section>
      )}
    </>
  );
}

/** Who would get which, as the sheet lists them: "Gold: Ana Quinn, 124 pts". */
function PodiumList({ podium }: { podium: readonly TrophyRow[] }) {
  return (
    <ul className="award-preview">
      {inOrder(podium).map((trophy) => (
        <li key={trophy.userId}>
          <Trophy metal={metalOf(trophy.place)} size={28} />
          <span>
            {METAL_WORDS[metalOf(trophy.place)]}: {trophy.displayName}, {ptsOf(trophy.points)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The organizer's button, and the sheet that asks first: who gets which trophy and which award, as
 * the database works them out now, and that it is written once. A refusal is said in the sheet, in the database's terms.
 */
function AwardTheTrophies({ trophies, table, done }: { trophies: TrophyStore; table: SeasonTable; done: () => void }) {
  const seasonId = table.season.id;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [awardedHere, setAwardedHere] = useState(false);
  const askPodium = useMemo(() => (asking ? () => trophies.loadPodium(seasonId) : null), [asking, trophies, seasonId]);
  const podium = useAnswer<TrophyRow[] | null>(askPodium, null, "Could not load who would get which trophy");
  // The awards too: they are written in the same tap, so they are read before it.
  const askAwards = useMemo(() => (asking ? () => trophies.loadAwardsDue(seasonId) : null), [asking, trophies, seasonId]);
  const awards = useAnswer<SeasonAward[] | null>(askAwards, null, "Could not load the awards the season would get");

  // The sheet goes, and one line stands in for the button until the page has read the trophies.
  function finish() {
    setAsking(false);
    setAwardedHere(true);
    done();
  }

  async function award() {
    setBusy(true);
    setProblem(null);
    try {
      await trophies.award(seasonId);
      finish();
    } catch (error) {
      // Awarded by someone else a moment ago: the page shows them.
      if (error instanceof AwardRefused && error.reason === "already") finish();
      else if (error instanceof AwardRefused) setProblem(REFUSAL_WORDS[error.reason]);
      else {
        console.error("Could not award the season's trophies", error);
        setProblem(ACTION_FAILED);
      }
    }
    setBusy(false);
  }

  return (
    <section className="notice award-offer screen-only" aria-label="The season's trophies">
      <p>{table.season.name} is over. Its top three have trophies waiting, and the season awards are worked out with them.</p>
      {awardedHere ? (
        <p role="status">The trophies are awarded.</p>
      ) : (
        <button type="button" className="button" onClick={() => setAsking(true)}>
          Award the trophies
        </button>
      )}
      {asking && (
        <Sheet
          question="Award the trophies?"
          yes="Award the trophies"
          working="Awarding"
          busy={busy}
          disabled={podium === null || podium.length === 0 || awards === null}
          onYes={() => void award()}
          onBack={() => {
            setAsking(false);
            setProblem(null);
          }}
        >
          {podium === null || awards === null ? (
            <p>Working out who gets which…</p>
          ) : (
            <>
              <PodiumList podium={podium} />
              <dl className="award-list award-confirm">
                {awardsToConfirm(awards).map(({ kind, title, lines }) => (
                  <div key={kind} className="award">
                    <dt>{title}</dt>
                    {lines.map((line) => (
                      <dd key={line}>{line}</dd>
                    ))}
                  </div>
                ))}
              </dl>
            </>
          )}
          <p>
            Everyone sees them the next time they open the season. They are written once: the app can&apos;t take a trophy back or move one, even if a
            result is corrected later.
          </p>
          {problem && (
            <p className="problem" role="alert">
              {problem}
            </p>
          )}
        </Sheet>
      )}
    </section>
  );
}
