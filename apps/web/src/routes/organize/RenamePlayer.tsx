// The player's sheet on the check-in list: their name, to change it, asked in the app's sheet
// (rule 5). The rules are the ones a player's own save has.
import { useEffect, useRef, useState } from "react";
import { Sheet } from "../../lib/Sheet";
import { checkPlayerName, NOT_ORGANIZER, roleTakenAway, StaleError, type OrganizerStore } from "../../organize/organize";
import { isDefaultName, NAME_MAX, NAME_MIN, NameTakenError } from "../../profile/profile";
import type { Named } from "./CheckInNames";

/** The name being typed for the player, and how saving it went. */
interface Naming {
  draft: string;
  problem: "name-length" | "name-taken" | null;
  failed: string | null;
  saving: boolean;
  /** Counts the problems said, so the keyboard goes back to the field each time one is. */
  told: number;
}

// The profile screen's words for the same rules (routes/Me.tsx), said of someone else.
const NAME_PROBLEMS: Record<"name-length" | "name-taken", string> = {
  "name-length": `A name needs ${NAME_MIN} to ${NAME_MAX} characters.`,
  "name-taken": "Someone else here already goes by that name. Add a last initial, so the pairings can tell them apart.",
};
const NAME_FAILED = "That didn't save. Check your connection and try again.";
const NAME_GONE = "That account has been removed, so its name can't be changed.";

/**
 * The sheet for `who`, up until it is saved or "Go back" is tapped (`onClose`). `onRenamed` is told
 * the new name once it is saved, before `reload` looks at the night again, so every board and table
 * shows it. Key it by the player, so another player's sheet starts afresh.
 */
export function RenamePlayer({
  organize,
  who,
  onRenamed,
  onClose,
  reload,
}: {
  organize: OrganizerStore;
  who: Named;
  onRenamed: (userId: string, name: string) => void;
  onClose: () => void;
  reload: (() => Promise<unknown>) | undefined;
}) {
  // A made-up name is not offered back as if it were theirs: the field starts empty for it.
  const [naming, setNaming] = useState<Naming>(() => ({
    draft: isDefaultName(who.displayName, who.userId) ? "" : who.displayName,
    problem: null,
    failed: null,
    saving: false,
    told: 0,
  }));
  const nameField = useRef<HTMLInputElement>(null);
  // A problem is said under the field, and the keyboard goes back to it, once it can be typed in again.
  const told = naming.told;
  useEffect(() => {
    if (told > 0) nameField.current?.focus();
  }, [told]);

  /**
   * Saves the name typed in the sheet, by the rules a player's own save has. A name another member
   * goes by is said under the field; anything else that stops it is said in the sheet, which stays
   * up with what was typed.
   */
  async function saveName() {
    if (naming.saving || !organize.renamePlayer) return;
    const checked = checkPlayerName(naming.draft);
    if (!checked.ok) {
      setNaming({ ...naming, problem: "name-length", failed: null, told: naming.told + 1 });
      return;
    }
    if (checked.name === who.displayName) {
      onClose();
      return;
    }
    setNaming({ ...naming, problem: null, failed: null, saving: true });
    try {
      await organize.renamePlayer(who.userId, checked.name);
      onRenamed(who.userId, checked.name);
      await reload?.();
    } catch (error) {
      if (error instanceof NameTakenError) {
        setNaming((before) => ({ ...before, problem: "name-taken", saving: false, told: before.told + 1 }));
        return;
      }
      console.error("Could not change the name", error);
      const failed = (await roleTakenAway(organize, error)) ? NOT_ORGANIZER : error instanceof StaleError ? NAME_GONE : NAME_FAILED;
      setNaming((before) => ({ ...before, failed, saving: false }));
    }
  }

  return (
    <Sheet
      question={`Change ${who.displayName}'s name?`}
      yes="Save the name"
      working="Saving"
      busy={naming.saving}
      onYes={() => void saveName()}
      onBack={onClose}
      fields={
        <div className="rename-form">
          <label htmlFor="rename-name">Name</label>
          <input
            id="rename-name"
            ref={nameField}
            value={naming.draft}
            // Stops at the rule's 40, as the player's own field does: it took 60, and
            // said the name was too long only after Save.
            maxLength={NAME_MAX}
            autoComplete="off"
            disabled={naming.saving}
            aria-invalid={naming.problem ? true : undefined}
            aria-describedby={naming.problem ? "rename-name-problem" : undefined}
            onChange={(event) => setNaming({ ...naming, draft: event.target.value, problem: null })}
            onKeyDown={(event) => {
              if (event.key === "Enter") void saveName();
            }}
          />
          {naming.problem && (
            <p className="problem" role="alert" id="rename-name-problem">
              {NAME_PROBLEMS[naming.problem]}
            </p>
          )}
          {naming.failed && (
            <p className="problem" role="alert">
              {naming.failed}
            </p>
          )}
        </div>
      }
    >
      <p>It shows on the pairings, the tables and the big screen at once, and goes in the audit log. They can change it again on their own profile.</p>
    </Sheet>
  );
}
