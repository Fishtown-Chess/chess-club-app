// What the organizer does to the night itself, under its title: open a draft, change it,
// cancel or delete it, reopen a cancelled night, and put an open one on the big screen.
import { useRef } from "react";
import { Link, useNavigate } from "react-router";
import { Confirm } from "../../lib/Confirm";
import type { Act, OrganizerNight, OrganizerStore } from "../../organize/organize";
import type { KeyboardTo } from "./useKeyboardAfterTap";

/** The night's own buttons. `toStatus` is where opening or cancelling leaves the keyboard: the night's line. */
export function NightActions({
  night,
  underWay,
  busy,
  act,
  organize,
  asking,
  setAsking,
  toStatus,
}: {
  night: OrganizerNight;
  /** A round is paired: the night is being played, so it is closed, not cancelled. */
  underWay: boolean;
  busy: string | null;
  act: Act;
  organize: OrganizerStore;
  asking: string | null;
  setAsking: (asking: "cancel" | "delete" | null) => void;
  toStatus: KeyboardTo;
}) {
  const navigate = useNavigate();
  const open = night.status === "open";
  // The buttons that ask, which "Go back" gives the keyboard back to.
  const cancelOpener = useRef<HTMLButtonElement>(null);
  const deleteOpener = useRef<HTMLButtonElement>(null);
  return (
    <>
      {(night.status === "draft" || open) && (
        <div className="night-actions">
          {night.status === "draft" && (
            <button
              type="button"
              className="button button-primary"
              disabled={busy !== null}
              onClick={() => act("open", () => organize.setNightStatus(night.id, "open"), undefined, undefined, toStatus)}
            >
              {busy === "open" ? "Opening" : "Open it"}
            </button>
          )}
          <Link className="button" to={`/organize/nights/${night.id}/edit`}>
            Change it
          </Link>
          {/* Once a round is paired the night is being played: it is closed, not cancelled.
              A draft is deleted, not cancelled: nobody has seen it, and a cancelled draft would show
              players a night that is off, which "Reopen it" would then open to them. */}
          {underWay || night.status === "draft" ? null : asking === "cancel" ? (
            <Confirm
              yes="Yes, cancel it"
              disabled={busy !== null}
              onYes={() => act("cancel", () => organize.setNightStatus(night.id, "cancelled"), undefined, undefined, toStatus)}
              onBack={() => setAsking(null)}
              returnTo={cancelOpener}
            >
              <p>Cancel {night.name}? Players see that it&apos;s off.</p>
            </Confirm>
          ) : (
            <button ref={cancelOpener} type="button" className="button button-quiet" onClick={() => setAsking("cancel")}>
              Cancel the meetup
            </button>
          )}
          {/* A draft made by mistake can go altogether: nobody has seen it. */}
          {night.status === "draft" &&
            (asking === "delete" ? (
              <Confirm
                yes="Yes, delete it"
                working="Deleting"
                busy={busy === "delete"}
                disabled={busy !== null}
                onYes={() =>
                  act("delete", async () => {
                    await organize.deleteDraft(night.id);
                    await navigate("/organize");
                  })
                }
                onBack={() => setAsking(null)}
                returnTo={deleteOpener}
              >
                <p>Delete {night.name}? It was never opened, so nobody has seen it. This can&apos;t be undone.</p>
              </Confirm>
            ) : (
              <button ref={deleteOpener} type="button" className="button button-quiet" onClick={() => setAsking("delete")}>
                Delete this draft
              </button>
            ))}
        </div>
      )}

      {night.status === "cancelled" && (
        <div className="night-actions">
          <button
            type="button"
            className="button button-primary"
            disabled={busy !== null}
            onClick={() => act("open", () => organize.setNightStatus(night.id, "open"), undefined, undefined, toStatus)}
          >
            {busy === "open" ? "Opening" : "Reopen it"}
          </button>
        </div>
      )}

      {/* For a TV or a projector at the front of the room. Players can't see a draft, so it has none. */}
      {open && (
        <p>
          <Link to={`/nights/${night.id}/big-screen`}>Put it on the big screen</Link>
        </p>
      )}
    </>
  );
}
