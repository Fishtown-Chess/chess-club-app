// Who is here, who is coming and who is waiting for a space, on the Meetup screen.
// They were three lists of names down the page, twenty-three names on a full night, between
// the player's next move and everything after it. Now a phone has one row, a few people's initials
// and the counts, which opens a tray with a part for each list; a laptop has the lists open in a
// panel beside the night, where there is room for them. The lists themselves are People's, as they
// were: a name, with the rating beside it, opens that player's card. In the panel a long list
// shows its first five names and "Show all 27"; the tray shows a whole list,
// being what a tap already opened.
import { useState, type ReactNode } from "react";
import type { BoardPlayer, NightCounts } from "../events/events";
import { AvatarStack } from "../lib/Avatar";
import { Icon } from "../lib/Icon";
import { Row, RowGroup } from "../lib/Row";
import { SegmentPanel, Segmented } from "../lib/Segmented";
import { Tray } from "../lib/Tray";
import { People } from "./TonightParts";

export interface ComingList {
  /** "Here", "Coming" or "Waiting": the list's heading, and its part of the tray. */
  title: string;
  people: readonly BoardPlayer[];
  /** Above the names: the line that asks a player who isn't on the list yet. */
  you?: ReactNode;
}

interface Props {
  /** The lists this night has just now, in the order the screen had them. None: nothing is drawn. */
  lists: readonly ComingList[];
  me: string;
  /** Who has asked to sit a round out, and which round. */
  sittingOut: ReadonlyMap<string, number>;
}

/** "5 here", "15 coming", "3 waiting": a list's count as the row says it. */
const counted = (list: ComingList) => `${list.people.length} ${list.title.toLowerCase()}`;

const WHOS_COMING = "Who's coming";

/**
 * How many names a long list shows in the laptop's panel. Five, asked for after
 * ten was still long: Here, Coming and Waiting, each at five and its button, fit one laptop window.
 */
const NAMES_SHOWN = 5;

/**
 * In place of the lists, for an account that has never checked in: the
 * meetup's numbers, which is all the database gives it, and one line that says when the names
 * show up. Nothing opens: there is no list behind it.
 */
export function ComingNumbers({ counts, parts }: { counts: NightCounts; parts: readonly ("here" | "coming" | "waiting")[] }) {
  const said = parts.filter((part) => part !== "waiting" || counts.waiting > 0).map((part) => `${counts[part]} ${part}`);
  if (said.length === 0) return null;
  return (
    <RowGroup className="whos-coming" label={WHOS_COMING}>
      <Row lead={<Icon name="people" />} title={said.join(" · ")} detail="Names show up once you've checked in to your first meetup." />
    </RowGroup>
  );
}

export function WhosComing({ lists, me, sittingOut }: Props) {
  const [open, setOpen] = useState(false);
  const [part, setPart] = useState<string | null>(null);
  const first = lists[0];
  if (!first) return null;
  // The part last chosen, while this night still has that list; otherwise the first.
  const shown = lists.find((list) => list.title === part) ?? first;
  const faces = (lists.find((list) => list.people.length > 0) ?? first).people.map((person) => person.displayName);
  const list = (which: ComingList, first?: number) => (
    <People title={which.title} people={which.people} me={me} sittingOut={sittingOut} you={which.you} first={first} />
  );
  return (
    <>
      {/* A phone's row. Its name says what it opens, then the counts the eye reads. */}
      <RowGroup className="phone-only whos-coming">
        <Row
          onClick={() => setOpen(true)}
          lead={<AvatarStack names={faces} />}
          title={
            <>
              {/* The space is outside the hidden words: a screen reader drops one at their end. */}
              <span className="visually-hidden">{WHOS_COMING}:</span> {counted(first)}
            </>
          }
          detail={lists.length > 1 ? lists.slice(1).map(counted).join(" · ") : undefined}
          chevron
        />
      </RowGroup>
      {open && (
        <Tray title={WHOS_COMING} onClose={() => setOpen(false)} className="whos-coming-tray">
          {lists.length > 1 && (
            <Segmented
              label={WHOS_COMING}
              id="whos-coming"
              segments={lists.map((each) => ({ value: each.title, label: each.title, count: each.people.length }))}
              value={shown.title}
              onChange={setPart}
            />
          )}
          {lists.length > 1 ? (
            <SegmentPanel id="whos-coming" value={shown.title}>
              {list(shown)}
            </SegmentPanel>
          ) : (
            list(shown)
          )}
        </Tray>
      )}
      {/* A laptop's panel, beside the night: every list, open, a long one at its first five names. */}
      <aside className="meetup-side laptop-only" aria-label={WHOS_COMING}>
        {lists.map((each) => (
          <div key={each.title}>{list(each, NAMES_SHOWN)}</div>
        ))}
      </aside>
    </>
  );
}
