// The pieces of People that are about bans: the fields of "Ban from the
// club", a banned player's row with "Lift the ban", and the concerns organizers flagged. People
// (routes/admin/People.tsx) lays them out and asks in the shared sheet.
//
// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
import type { RefObject } from "react";
import { Link } from "react-router";
import { ROLE_WORDS } from "../people/people";
import { RULES_PATH } from "../terms/terms";
import {
  REASON_MOST,
  banDay,
  endedAt,
  liftBanId,
  ruleChoices,
  ruleLabel,
  untilWords,
  type Ban,
  type BanDraft,
  type BanProblem,
  type Concern,
} from "./bans";

const BAN_PROBLEMS: Record<BanProblem, string> = {
  "until-missing": "Choose the day the ban ends.",
  "until-past": "Choose a day after today.",
  "reason-missing": "Say why, in a sentence. Only admins will read it.",
  "reason-long": `A reason is ${REASON_MOST} characters at most.`,
};

/** The rules, by their heading on /rules, for the list to choose from. */
function ruleGroups() {
  const groups = new Map<string, { id: string; label: string }[]>();
  for (const choice of ruleChoices()) groups.set(choice.group, [...(groups.get(choice.group) ?? []), choice]);
  return [...groups];
}

/** A rule a ban named, as a link to its line on /rules. */
function RuleLink({ id }: { id: string }) {
  return <Link to={`${RULES_PATH}#${id}`}>{ruleLabel(id) ?? "A rule no longer on the page"}</Link>;
}

/**
 * How long, why, and which rule: what "Ban from the club" asks before it goes ahead. Under them, a
 * ban the player had before and what organizers flagged about them, for the admin deciding.
 */
export function BanFields({
  draft,
  onChange,
  problems,
  busy,
  failed,
  earlier,
  concerns,
  min,
  now,
  untilRef,
  reasonRef,
}: {
  draft: BanDraft;
  onChange: (draft: BanDraft) => void;
  problems: Partial<Record<"until" | "reason", BanProblem>>;
  busy: boolean;
  /** The ban did not save: say so in the sheet, which stays up with what the admin wrote. */
  failed: boolean;
  earlier: readonly Ban[];
  concerns: readonly Concern[];
  /** The first day the date can be: tomorrow, on the club's clock. */
  min: string;
  now: Date;
  untilRef: RefObject<HTMLInputElement | null>;
  reasonRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const set = (change: Partial<BanDraft>) => onChange({ ...draft, ...change });
  return (
    <div className="ban-form">
      <fieldset className="ban-length">
        <legend>How long</legend>
        <label>
          <input type="radio" name="ban-length" checked={draft.length === "date"} disabled={busy} onChange={() => set({ length: "date" })} />
          Until a date
        </label>
        <label>
          <input
            type="radio"
            name="ban-length"
            checked={draft.length === "lifted"}
            disabled={busy}
            onChange={() => set({ length: "lifted" })}
          />
          Until an admin lifts it
        </label>
      </fieldset>
      {draft.length === "date" && (
        <>
          <label htmlFor="ban-until">Until</label>
          <input
            id="ban-until"
            type="date"
            min={min}
            value={draft.until}
            disabled={busy}
            ref={untilRef}
            aria-invalid={problems.until ? true : undefined}
            aria-describedby={problems.until ? "ban-until-hint ban-until-problem" : "ban-until-hint"}
            onChange={(event) => set({ until: event.target.value })}
          />
          <p className="small muted" id="ban-until-hint">
            They can come back on this day.
          </p>
          {problems.until && (
            <p className="problem" role="alert" id="ban-until-problem">
              {BAN_PROBLEMS[problems.until]}
            </p>
          )}
        </>
      )}
      <label htmlFor="ban-reason">Why</label>
      <textarea
        id="ban-reason"
        rows={3}
        maxLength={REASON_MOST}
        value={draft.reason}
        disabled={busy}
        ref={reasonRef}
        aria-invalid={problems.reason ? true : undefined}
        aria-describedby={problems.reason ? "ban-reason-hint ban-reason-problem" : "ban-reason-hint"}
        onChange={(event) => set({ reason: event.target.value })}
      />
      <p className="small muted" id="ban-reason-hint">
        Only admins read this. {REASON_MOST} characters at most.
      </p>
      {problems.reason && (
        <p className="problem" role="alert" id="ban-reason-problem">
          {BAN_PROBLEMS[problems.reason]}
        </p>
      )}
      <label htmlFor="ban-rule">Which rule, if one fits</label>
      <select id="ban-rule" value={draft.rule} disabled={busy} onChange={(event) => set({ rule: event.target.value })}>
        <option value="">None of them</option>
        {ruleGroups().map(([group, rules]) => (
          <optgroup key={group} label={group}>
            {rules.map((rule) => (
              <option key={rule.id} value={rule.id}>
                {rule.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {earlier.length > 0 && (
        <section className="ban-record" aria-label="Banned before">
          <h3 className="label">Banned before</h3>
          <ul>
            {earlier.map((ban) => (
              <li key={ban.id}>
                <span className="small muted">
                  {banDay(ban.startsAt, now)} to {banDay(endedAt(ban) ?? ban.startsAt, now)}
                  {ban.liftedAt ? ", lifted" : ""}
                </span>
                <span>{ban.reason}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {concerns.length > 0 && (
        <section className="ban-record" aria-label="Concerns from organizers">
          <h3 className="label">Concerns from organizers</h3>
          <ul>
            {concerns.map((concern) => (
              <li key={concern.id}>
                <span className="small muted">
                  {concern.by?.displayName ?? "An organizer"}, {banDay(concern.at, now)}
                </span>
                <span>{concern.note}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {failed && (
        <p className="problem" role="alert">
          That didn&apos;t save. Check your connection and try again.
        </p>
      )}
    </div>
  );
}

/**
 * A banned player on People: their name with how long the ban has left, who set it and when, the
 * rule it named, why, and "Lift the ban".
 */
export function BannedRow({ ban, onLift, failed, now }: { ban: Ban; onLift: (ban: Ban) => void; failed: string | null; now: Date }) {
  return (
    <li>
      <div className="person-row">
        <span className="person">
          <bdi>{ban.player.displayName}</bdi>{" "}
          <span className="label person-role phone-only">{untilWords(ban, now)}</span>
        </span>
        {/* On a laptop: the role's column, and the ban's in place of the tag. */}
        <span className="wide-only person-cell">{ROLE_WORDS.player}</span>
        <span className="wide-only person-cell">Banned {untilWords(ban, now).replace(/^Until/, "until")}</span>
        <span className="person-actions">
          <button type="button" id={liftBanId(ban.player.userId)} className="button button-quiet person-change" onClick={() => onLift(ban)}>
            Lift the ban <span className="visually-hidden">on {ban.player.displayName}</span>
          </button>
        </span>
      </div>
      <div className="ban-detail">
        <p className="small muted">
          Banned by {ban.by?.displayName ?? "an admin"} on {banDay(ban.startsAt, now)}.
        </p>
        {ban.rule && (
          <p className="small">
            <RuleLink id={ban.rule} />
          </p>
        )}
        <p className="small">{ban.reason}</p>
      </div>
      {failed && (
        <p className="small problem" role="alert">
          {failed}
        </p>
      )}
    </li>
  );
}

/** What organizers flagged, newest first, for the admins. */
export function ConcernList({ concerns, now }: { concerns: readonly Concern[]; now: Date }) {
  return (
    <section className="organize-checkin" aria-labelledby="people-concerns">
      <h2 className="label" id="people-concerns">
        Concerns from organizers · {concerns.length}
      </h2>
      {concerns.length === 0 ? (
        <p className="muted">None flagged. Organizers can flag one under Organize.</p>
      ) : (
        <ol className="past-nights role-changes">
          {concerns.map((concern) => (
            <li key={concern.id}>
              <span>
                About <bdi>{concern.player.displayName}</bdi>
              </span>
              <span>{concern.note}</span>
              <span className="small muted">
                From {concern.by?.displayName ?? "an organizer"}, {banDay(concern.at, now)}
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className="small muted">Only admins read these. Each is kept for a year.</p>
    </section>
  );
}
