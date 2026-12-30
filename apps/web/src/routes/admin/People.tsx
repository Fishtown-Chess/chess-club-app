import { useEffect, useMemo, useRef, useState } from "react";
import type { AccountStore } from "../../account/account";
import { LeavingList } from "../../account/LeavingList";
import { useAuth } from "../../auth/auth";
import { BanFields, BannedRow, ConcernList } from "../../bans/BanParts";
import {
  BanChangedError,
  banQuestion,
  bansInForce,
  checkBan,
  earlierBans,
  liftBanId,
  liftQuestion,
  newBanDraft,
  type Ban,
  type BanDraft,
  type BanProblem,
  type BanStore,
  type Concern,
} from "../../bans/bans";
import { clockTime, clubDate, dayLabel } from "../../events/events";
import { ROLE_WORDS, describeChange, findPeople, groupByRole, roleAction, roleQuestion, type ClubPerson, type PeopleStore, type RoleChange } from "../../people/people";
import { Avatar } from "../../lib/Avatar";
import { WideHead } from "../../lib/WideHead";
import { Sheet } from "../../lib/Sheet";
import { useLoaded } from "../../lib/useLoaded";
import { Waiting } from "../../lib/Waiting";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const CHANGE_FAILED = "That didn't change. Check your connection and try again.";
/** Said when the list could not be read again after a change: the change went through, the list may be behind it. */
export const STALE_LIST = "That went through, but we couldn't fetch the list again, so it may be out of date. Check your connection.";
const BAN_CHANGED = "That changed on another phone while this was open. The list is up to date now, so look again.";

const realNow = () => new Date();

interface Props {
  /** Null only in a build with no backend, where nobody can be signed in. */
  people: PeopleStore | null;
  /** Bans and the concerns organizers flagged. Left out, the screen is roles alone. */
  bans?: BanStore | null;
  /** The accounts whose own player asked for them to be deleted. Left out, the screen does not list them. */
  account?: AccountStore | null;
  /** The time, for the tests. */
  now?: () => Date;
}

/** The id of the line that says the list may be out of date, where the keyboard goes when it appears after a change. */
const STALE_ID = "people-stale";
/** What the screen reads: everyone, the role log, the bans and the concerns. */
interface PeopleRead {
  everyone: ClubPerson[];
  changes: RoleChange[];
  bans: Ban[];
  concerns: Concern[];
}

/** The id of a person's "Change role", so the keyboard can be put back on it once the list is read again. */
const changeRoleId = (userId: string) => `change-role-${userId}`;
/** The id of a player's "Ban from the club", likewise. */
const banButtonId = (userId: string) => `ban-${userId}`;

/** What the sheet is asking about: a role, a ban, or lifting one. */
type Asking = { kind: "role"; person: ClubPerson } | { kind: "ban"; person: ClubPerson } | { kind: "lift"; ban: Ban };

/**
 * Use inside RequireRole(isAdmin). Everyone's role, searched by name: an admin makes a player
 * an organizer, or takes it back, and sees the latest role changes from the audit log. Admins are
 * not made here. The policies are the real gate: only an admin can write a role.
 *
 * The search comes first, then the few who run the night, then anyone banned, then the players.
 * A role changes, a ban starts and a ban is lifted only after a question in a sheet
 * from the bottom of the screen, so nothing is written on one tap. The concerns organizers flagged
 * are under the lists, for the admins alone.
 */
export function People({ people, bans = null, account = null, now = realNow }: Props) {
  const { state } = useAuth();
  const me = state.status === "signed-in" ? state.session.user.id : "";
  const read = useMemo(
    () =>
      people
        ? async (): Promise<PeopleRead> => {
            const [everyone, changes, banList, concerns] = await Promise.all([
              people.loadPeople(),
              people.loadRoleChanges(),
              bans ? bans.loadBans() : Promise.resolve([]),
              bans ? bans.loadConcerns() : Promise.resolve([]),
            ]);
            return { everyone, changes, bans: banList, concerns };
          }
        : null,
    [people, bans],
  );
  // The first read, with the loading line while it is under way.
  const loaded = useLoaded(read, "the people and their roles");
  // What was read again after a change, and whether that look failed. The list on screen
  // stays up while it looks: going back to the loading line after every change lost the admin's
  // place, and a failed look must not hide that the change itself went through.
  const [again, setAgain] = useState<{ from: typeof read; value: PeopleRead | null; stale: boolean } | null>(null);
  const looks = useRef(0);
  const [query, setQuery] = useState("");
  // What the sheet is asking about.
  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState(false);
  // Whose row says the last change did not go through, and what it says.
  const [failed, setFailed] = useState<{ userId: string; message: string } | null>(null);
  // The ban being written in the sheet, what is wrong with it, and whether it failed to save.
  const [draft, setDraft] = useState<BanDraft>(() => newBanDraft(now()));
  const [problems, setProblems] = useState<Partial<Record<"until" | "reason", BanProblem>>>({});
  const [banFailed, setBanFailed] = useState(false);
  const untilField = useRef<HTMLInputElement>(null);
  const reasonField = useRef<HTMLTextAreaElement>(null);
  // After a change the list is read again, and the person may now be in another group. Once it is
  // back, the keyboard goes to the button of theirs there that would undo it.
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    if (loaded.name !== "ready" || refocus.current === null) return;
    document.getElementById(refocus.current)?.focus();
    refocus.current = null;
  }, [loaded, again]);

  if (!people) return null;

  /**
   * Reads the list and the log again after a change, keeping what is shown until the answer is
   * back. When the look fails, the list stays as it was, a line says it may be out of date, and
   * the keyboard goes there if it was waiting to go to the changed row.
   */
  async function lookAgain() {
    if (!read) return;
    const mine = ++looks.current;
    try {
      const value = await read();
      if (mine === looks.current) setAgain({ from: read, value, stale: false });
    } catch (error) {
      console.error("Could not load the people and their roles again", error);
      if (mine !== looks.current) return;
      if (refocus.current !== null) refocus.current = STALE_ID;
      setAgain((before) => ({ from: read, value: before?.from === read ? before.value : null, stale: true }));
    }
  }

  async function change(person: ClubPerson) {
    const action = roleAction(person);
    if (!people || busy || action === null) return;
    setBusy(true);
    setFailed(null);
    try {
      await people.setOrganizer(person.userId, action === "grant", me);
      refocus.current = changeRoleId(person.userId);
      setAsking(null);
      setBusy(false);
      await lookAgain();
      return;
    } catch (error) {
      console.error("Could not change the role", error);
      setFailed({ userId: person.userId, message: CHANGE_FAILED });
    }
    setAsking(null);
    setBusy(false);
  }

  async function banNow(person: ClubPerson) {
    if (!bans || busy) return;
    const checked = checkBan(person.userId, draft, now());
    if ("problems" in checked) {
      setProblems(checked.problems);
      (checked.problems.until ? untilField : reasonField).current?.focus();
      return;
    }
    setBusy(true);
    setBanFailed(false);
    try {
      await bans.ban(checked.ban);
      refocus.current = liftBanId(person.userId);
      setAsking(null);
      setBusy(false);
      await lookAgain();
      return;
    } catch (error) {
      if (error instanceof BanChangedError) {
        // They were banned already, or are no longer a player: the list was out of date.
        setFailed({ userId: person.userId, message: BAN_CHANGED });
        setAsking(null);
        setBusy(false);
        await lookAgain();
        return;
      }
      // What the admin wrote stays in the sheet, to try again.
      console.error("Could not ban the player", error);
      setBanFailed(true);
    }
    setBusy(false);
  }

  async function liftNow(ban: Ban) {
    if (!bans || busy) return;
    setBusy(true);
    setFailed(null);
    try {
      await bans.lift(ban.id);
      refocus.current = banButtonId(ban.player.userId);
    } catch (error) {
      if (!(error instanceof BanChangedError)) console.error("Could not lift the ban", error);
      setFailed({ userId: ban.player.userId, message: error instanceof BanChangedError ? BAN_CHANGED : CHANGE_FAILED });
    }
    setAsking(null);
    setBusy(false);
    await lookAgain();
  }

  function ask(next: Asking) {
    setAsking(next);
    setFailed(null);
    if (next.kind === "ban") {
      setDraft(newBanDraft(now()));
      setProblems({});
      setBanFailed(false);
    }
  }

  const at = now();
  const fresh = again?.from === read ? again : null;
  const ready = loaded.name === "ready" ? (fresh?.value ?? loaded.value) : null;
  const stale = fresh?.stale ?? false;
  return (
    <section className="tonight wide">
      <h1>People</h1>
      {loaded.name !== "ready" || !ready ? (
        <Waiting loaded={loaded.name === "failed" ? loaded : { name: "loading" }} what="people" />
      ) : (
        <>
          {stale && (
            <p className="small" role="status" id={STALE_ID} tabIndex={-1}>
              {STALE_LIST}{" "}
              <button type="button" className="button button-quiet" onClick={() => void lookAgain()}>
                Look again
              </button>
            </p>
          )}
          {/* What organizers have flagged is waiting on the admin, so it leads while there is any
              (rule 1). It was under every name on the page. With none, the line that
              says so is at the foot, as it was. */}
          {bans && ready.concerns.length > 0 && <ConcernList concerns={ready.concerns} now={at} />}
          <form className="member-search people-search" role="search" onSubmit={(event) => event.preventDefault()}>
            <label htmlFor="people-find">Find a person</label>
            <input
              id="people-find"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              autoComplete="off"
            />
          </form>
          <PeopleList
            people={findPeople(ready.everyone, query)}
            banned={bansInForce(ready.bans, at)}
            canBan={bans !== null}
            failed={failed}
            now={at}
            onAsk={ask}
          />
          {bans && ready.concerns.length === 0 && <ConcernList concerns={ready.concerns} now={at} />}
          {/* Who is on the way out, read again after a ban or a role, either of which cancels a removal. */}
          <LeavingList account={account} readAgain={again} now={at} />
          <section className="organize-checkin" aria-labelledby="people-changes">
            <h2 className="label" id="people-changes">
              Recent role changes
            </h2>
            {ready.changes.length === 0 ? (
              <p className="muted">No role changes yet.</p>
            ) : (
              <ol className="past-nights role-changes">
                {ready.changes.map((entry) => (
                  <li key={entry.id}>
                    <span>{describeChange(entry)}</span>
                    <span className="small muted">
                      {dayLabel(entry.at, at)}, {clockTime(entry.at)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            <p className="small muted">From the audit log, newest first.</p>
          </section>
        </>
      )}
      {asking?.kind === "role" && <RoleSheet person={asking.person} busy={busy} onYes={() => void change(asking.person)} onBack={() => setAsking(null)} />}
      {asking?.kind === "ban" && ready && (
        <Sheet
          question={banQuestion(asking.person).ask}
          yes={banQuestion(asking.person).yes}
          working="Saving"
          busy={busy}
          onYes={() => void banNow(asking.person)}
          onBack={() => setAsking(null)}
          fields={
            <BanFields
              draft={draft}
              onChange={(next) => {
                setProblems((before) => stillWrong(before, draft, next));
                setDraft(next);
              }}
              problems={problems}
              busy={busy}
              failed={banFailed}
              earlier={earlierBans(ready.bans, asking.person.userId, at)}
              concerns={ready.concerns.filter((concern) => concern.player.userId === asking.person.userId)}
              min={tomorrow(at)}
              now={at}
              untilRef={untilField}
              reasonRef={reasonField}
            />
          }
        >
          <p>{banQuestion(asking.person).says}</p>
        </Sheet>
      )}
      {asking?.kind === "lift" && (
        <Sheet
          question={liftQuestion(asking.ban).ask}
          yes={liftQuestion(asking.ban).yes}
          working="Saving"
          busy={busy}
          onYes={() => void liftNow(asking.ban)}
          onBack={() => setAsking(null)}
        >
          <p>{liftQuestion(asking.ban).says}</p>
        </Sheet>
      )}
    </section>
  );
}

/** The problems that still stand once the admin changes the form: a field's goes when it is changed. */
function stillWrong(
  before: Partial<Record<"until" | "reason", BanProblem>>,
  was: BanDraft,
  next: BanDraft,
): Partial<Record<"until" | "reason", BanProblem>> {
  const kept: Partial<Record<"until" | "reason", BanProblem>> = {};
  if (before.until && next.until === was.until && next.length === was.length) kept.until = before.until;
  if (before.reason && next.reason === was.reason) kept.reason = before.reason;
  return kept;
}

/** The day after `now` on the club's clock: the first a ban can end on. */
function tomorrow(now: Date): string {
  const [year = 0, month = 1, day = 1] = clubDate(now).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

/** "Make Jo Kim an organizer?", or the same for taking it away, in the shared sheet. */
function RoleSheet({ person, busy, onYes, onBack }: { person: ClubPerson; busy: boolean; onYes: () => void; onBack: () => void }) {
  const asked = roleQuestion(person);
  if (!asked) return null;
  return (
    <Sheet question={asked.ask} yes={asked.yes} working="Saving" busy={busy} onYes={onYes} onBack={onBack}>
      <p>{asked.says}</p>
    </Sheet>
  );
}

/** The few who run the night, admins first, then anyone banned, then the players, each group counted. */
function PeopleList({
  people,
  banned,
  canBan,
  failed,
  now,
  onAsk,
}: {
  people: ClubPerson[];
  /** The bans in force, by player. */
  banned: ReadonlyMap<string, Ban>;
  canBan: boolean;
  failed: { userId: string; message: string } | null;
  now: Date;
  onAsk: (asking: Asking) => void;
}) {
  if (people.length === 0) return <p className="muted">Nobody by that name has an account.</p>;
  const { running, players } = groupByRole(people);
  const bannedRows = players.flatMap((person) => {
    const ban = banned.get(person.userId);
    return ban ? [{ ...ban, player: { userId: person.userId, displayName: person.displayName } }] : [];
  });
  const free = players.filter((person) => !banned.has(person.userId));
  const failedFor = (userId: string) => (failed?.userId === userId ? failed.message : null);
  const row = (person: ClubPerson, tagged: boolean) => (
    <PersonRow key={person.userId} person={person} tagged={tagged} canBan={canBan && !tagged} failed={failedFor(person.userId)} onAsk={onAsk} />
  );
  const groups = [
    { id: "people-running", title: "Runs the meetup", rows: running.map((person) => row(person, true)) },
    {
      id: "people-banned",
      title: "Banned",
      rows: bannedRows.map((ban) => (
        <BannedRow key={ban.id} ban={ban} failed={failedFor(ban.player.userId)} now={now} onLift={(lifting) => onAsk({ kind: "lift", ban: lifting })} />
      )),
    },
    { id: "people-players", title: "Players", rows: free.map((person) => row(person, false)) },
  ].filter((group) => group.rows.length > 0);
  // On a laptop the groups take the shell's whole width, a row a person with a column for the role
  // and one for a ban, under one set of headings. The screen reads names,
  // roles and bans, not ratings, nights or when someone last came, so it has no column for those.
  const head = <WideHead key="head" className="goes-wide people-columns" cells={["Name", "Role", "Ban", ""]} />;
  return [
    head,
    ...groups.map((group) => (
      <section key={group.id} className="organize-group people-group goes-wide" aria-labelledby={group.id}>
        <h2 className="label" id={group.id}>
          {group.title} · {group.rows.length}
        </h2>
        <ul className="people-list" aria-labelledby={group.id}>
          {group.rows}
        </ul>
        {/* Said where it bites: an admin's row has no "Change role", and nobody here can be banned. */}
        {group.id === "people-running" && (
          <p className="small muted">
            Making someone an admin isn&apos;t done here. It is rare and deliberate, so it is a change in the database.
            {canBan && " To ban an organizer, make them a player first."}
          </p>
        )}
      </section>
    )),
  ];
}

/**
 * One person: their name, their role as a tag among those who run the night, and quiet buttons at
 * the right that open the sheet: "Change role", and on a player's row "Ban from the club". An
 * admin's row has none: there is nothing to do to it here.
 */
function PersonRow({
  person,
  tagged,
  canBan,
  failed,
  onAsk,
}: {
  person: ClubPerson;
  /** Their role is shown: in the group of those who run the night, where it differs from row to row. */
  tagged: boolean;
  /** A player's row offers a ban. */
  canBan: boolean;
  /** What their last change said when it did not go through. */
  failed: string | null;
  onAsk: (asking: Asking) => void;
}) {
  const roles = roleAction(person) !== null;
  return (
    <li>
      <div className="person-row">
        <span className="person">
          {/* Their initials, for the eye: inside the name's cell, so a laptop's columns stay put. */}
          <Avatar name={person.displayName} />
          <bdi>{person.displayName}</bdi>
          {/* The space is for a screen reader, so the name and the role don't run together. */}
          {tagged && (
            <>
              {" "}
              <span className="label person-role phone-only">{ROLE_WORDS[person.role]}</span>
            </>
          )}
        </span>
        {/* On a laptop the role has a column on every row, in place of the tag, and so does a ban:
an organizer or an admin can't be banned, so theirs is empty. */}
        <span className="wide-only person-cell">{ROLE_WORDS[person.role]}</span>
        <span className="wide-only person-cell">{tagged ? "" : "Not banned"}</span>
        {(roles || canBan) && (
          <span className="person-actions">
            {roles && (
              <button
                type="button"
                id={changeRoleId(person.userId)}
                className="button button-quiet person-change"
                onClick={() => onAsk({ kind: "role", person })}
              >
                {/* Forty buttons all called "Change role" would say nothing to a screen reader, which
                    hears "Change role for Jo Kim". The eye reads one word, "Role", so that a row is
                    one line on a phone: the row already says whose it is. */}
                <span className="visually-hidden">Change</span> <span className="person-act">role</span>{" "}
                <span className="visually-hidden">for {person.displayName}</span>
              </button>
            )}
            {canBan && (
              <button
                type="button"
                id={banButtonId(person.userId)}
                className="button button-quiet person-change"
                onClick={() => onAsk({ kind: "ban", person })}
              >
                {/* As "Change role for Jo Kim". The eye reads "Ban". */}
                <span className="person-act">Ban</span> <span className="visually-hidden">from the club for {person.displayName}</span>
              </button>
            )}
          </span>
        )}
      </div>
      {failed && (
        <p className="small problem" role="alert">
          {failed}
        </p>
      )}
    </li>
  );
}
