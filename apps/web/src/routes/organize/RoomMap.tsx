// The organizer's map of the boards at an open social meetup that keeps finding games: what needs them, a tile for each board, and a tray for each board with the one tap
// that fits it. Every tap is the database's to make (casual_organizer_tap_as()); what it did is said
// under the boards, with Undo for about ten seconds.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { isolateName, type Tonight } from "../../events/events";
import { Tray } from "../../lib/Tray";
import { StaleError, type Act, type OrganizerNight, type OrganizerStore, type OrganizerTap, type Undoing } from "../../organize/organize";
import { canSitWith, doneOf, needsYou, needWords, notInAGame, tapLine, tilesOf, tileWords, type DoneTap, type Person, type Tile } from "./room-map";
import { UndoLine } from "./UndoLine";

/** A tray as it was when it was opened: a look again does not move its buttons under the organizer's thumb. The database turns away a tap the room has moved past. */
type Opened = { kind: "board"; tile: Tile; names: (Person & { note: string | null })[] } | { kind: "idle"; names: Person[] };

export function RoomMap({
  night,
  details,
  now,
  busy,
  act,
  undoing,
  organize,
}: {
  night: OrganizerNight;
  details: Tonight;
  /** The time as the page was drawn. */
  now: Date;
  busy: string | null;
  act: Act;
  undoing: Undoing;
  organize: OrganizerStore;
}) {
  const id = useId();
  const [opened, setOpened] = useState<Opened | null>(null);
  /** The latest tap that went through: its line, the id its Undo takes, and what a refusal of that Undo names. */
  const [latest, setLatest] = useState<{ done: DoneTap; tapId: string; about: string } | null>(null);
  // The meetup as the page has it, for a tap that answers: a look already on its way when the tap
  // was made read the room before it, so only a look after the answer says where the tap left it.
  const onScreen = useRef(details);
  useEffect(() => {
    onScreen.current = details;
  });
  const roomTap = organize.roomTap?.bind(organize);
  const takeBack = organize.takeBackRoomTap?.bind(organize);
  const tiles = tilesOf(details, now);
  const need = needsYou(details, now);
  const words = need && needWords(need);
  const needTile = need?.kind === "waited" ? tiles.find((tile) => tile.board === need.board) : undefined;
  const idle = notInAGame(details);
  const free = tiles.filter((tile) => tile.kind === "free").length;
  const line = undoing.done.find((item) => item.key === "room");

  const openBoard = (tile: Tile) => setOpened({ kind: "board", tile, names: tile.kind === "waiting" ? canSitWith(details, tile.board) : [] });
  const tap = (what: OrganizerTap, about: string) => {
    if (!roomTap) return;
    const done = doneOf(what, details);
    const run = async () => {
      const tapId = await roomTap(night.id, what);
      // The room was already as the tap says: another phone got there first.
      if (tapId === null) throw new StaleError();
      setLatest({ done: { ...done, seen: onScreen.current }, tapId, about });
    };
    setOpened(null);
    act("room", run, about, { key: "room", text: done.said, detail: "" });
  };
  const tapButton = (label: string, what: OrganizerTap, about: string, className = "button button-primary") => (
    <button type="button" className={className} disabled={busy !== null} onClick={() => tap(what, about)}>
      {label}
    </button>
  );

  return (
    <>
      {/* One element in both states, so a screen reader is told as soon as something needs the organizer. */}
      {words === null ? (
        <div className="room-needs" role="status">
          <p>Nothing needs you.</p>
          <p className="small muted">Nobody has waited 5 minutes or is without a board.</p>
        </div>
      ) : (
        <div className="room-needs room-needs-you" role="status">
          <div>
            <p className="room-needs-label">{words.label}</p>
            <p id={`${id}-need`}>{words.line}</p>
            {words.hint && <p className="small muted">{words.hint}</p>}
          </div>
          {needTile && (
            <button type="button" className="button button-primary" aria-describedby={`${id}-need`} disabled={busy !== null} onClick={() => openBoard(needTile)}>
              Seat someone
            </button>
          )}
        </div>
      )}
      {/* Where the keyboard goes once a tap's Undo has gone through. */}
      <h3 className="label" id={`${id}-boards`} data-row="room" tabIndex={-1}>
        Boards · {free === 0 ? "none free" : `${free} free`}
      </h3>
      <ul className="room-tiles" aria-labelledby={`${id}-boards`}>
        {tiles.map((tile) => (
          <li key={tile.board}>
            <button
              type="button"
              className={`room-tile room-tile-${tile.kind === "waiting" && tile.long ? "long" : tile.kind}`}
              aria-label={tileWords(tile).label}
              disabled={busy !== null}
              onClick={() => openBoard(tile)}
            >
              <span className="room-tile-board">{tile.board}</span>
              <span className="room-tile-sub">{tileWords(tile).sub}</span>
            </button>
          </li>
        ))}
      </ul>
      {/* The latest tap's line takes the place of the hint, so nothing under it moves. */}
      {line && latest && takeBack ? (
        <UndoLine
          item={{ ...line, text: tapLine(latest.done, details, now) }}
          undoing={undoing}
          busy={busy}
          run={() => takeBack(night.id, latest.tapId)}
          about={latest.about}
        />
      ) : (
        <p className="small muted room-hint">A board with minutes has someone waiting. Tap any board to say what you see there.</p>
      )}
      <button type="button" className="room-row" disabled={busy !== null} onClick={() => setOpened({ kind: "idle", names: idle })}>
        <span>Not in a game · {idle.length}</span>
        <span className="chevron" aria-hidden="true" />
      </button>

      {opened?.kind === "board" && (
        <Tray title={`Board ${opened.tile.board}`} detail={tileWords(opened.tile).line} onClose={() => setOpened(null)}>
          {opened.tile.kind === "playing" && tapButton("Their game is over", { kind: "end", gameId: opened.tile.gameId }, `Board ${opened.tile.board}`)}
          {opened.tile.kind === "free" && tapButton("Someone is playing here", { kind: "mark", board: opened.tile.board }, `Board ${opened.tile.board}`)}
          {opened.tile.kind === "in-use" && tapButton("It's free again", { kind: "free", board: opened.tile.board }, `Board ${opened.tile.board}`)}
          {opened.tile.kind === "waiting" && (
            <WaitingTaps tile={opened.tile} names={opened.names} tap={tap} tapButton={tapButton} busy={busy} />
          )}
        </Tray>
      )}
      {opened?.kind === "idle" && (
        <Tray
          title="Not in a game"
          detail={opened.names.length > 0 ? "Checked in, not playing and not waiting." : "Everyone checked in is in a game or waiting for one."}
          onClose={() => setOpened(null)}
        >
          {opened.names.length > 0 && (
            <>
              <h3 className="room-names-head">Find a game for</h3>
              <ul className="room-names">
                {opened.names.map((person) => (
                  <li key={person.userId}>
                    {tapButton(person.name, { kind: "find_for", playerId: person.userId }, person.name, "button")}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Tray>
      )}
    </>
  );
}

/** A board where someone waits: who can sit with them, and that they have gone. */
function WaitingTaps({
  tile,
  names,
  tap,
  tapButton,
  busy,
}: {
  tile: Extract<Tile, { kind: "waiting" }>;
  names: (Person & { note: string | null })[];
  tap: (what: OrganizerTap, about: string) => void;
  tapButton: (label: string, what: OrganizerTap, about: string, className?: string) => ReactNode;
  busy: string | null;
}) {
  const who = isolateName(tile.who.name);
  return (
    <>
      {names.length === 0 ? (
        <p>Nobody is free to seat with {who} right now.</p>
      ) : (
        <h3 className="room-names-head">Seat someone with {who}</h3>
      )}
      {names.length > 0 && (
        <ul className="room-names">
          {names.map((person) => (
            <li key={person.userId}>
              <button type="button" className="button" disabled={busy !== null} onClick={() => tap({ kind: "seat", board: tile.board, playerId: person.userId, withId: tile.who.userId }, person.name)}>
                {person.name}
                {person.note && (
                  <>
                    {" "}
                    <span className="room-names-note">{person.note}</span>
                  </>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {tapButton(`${who} isn't waiting any more`, { kind: "drop", playerId: tile.who.userId }, tile.who.name, "button button-quiet room-drop")}
    </>
  );
}
