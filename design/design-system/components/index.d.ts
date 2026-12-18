// Documentation only. The cards are static markup styled by bundle.css; these are the props of the
// React components in apps/web/src that take any.
import type { ReactNode } from "react";

export interface ConfirmProps {
  /** The question, as the screen words it: usually one paragraph. */
  children: ReactNode;
  /** The button that goes ahead: "Yes, cancel it". */
  yes: string;
  /** What that button says while its write is in flight, if it says anything different. */
  working?: string;
  /** Its write is in flight. */
  busy?: boolean;
  /** Some write is in flight, so nothing more can be started. */
  disabled: boolean;
  /** The go-ahead button is the screen's main one. Default true. */
  primary?: boolean;
  /** "Go back" waits too while a write is in flight. */
  holdBack?: boolean;
  onYes: () => void;
  onBack: () => void;
}

/** The question before something big, from the bottom of the screen (rule 5): a role, closing a night. */
export interface SheetProps {
  /** The question, which names the sheet: "Make Jo Kim an organizer?" */
  question: ReactNode;
  /** What going ahead does, and whether it can be taken back. */
  children?: ReactNode;
  /** What the question needs filled in first, under what it says: a ban's length and reason. */
  fields?: ReactNode;
  /** The button that goes ahead, in the action's own words: "Make organizer", "Close the night". */
  yes: string;
  /** What that button says while its write is in flight: "Saving", "Closing". */
  working?: string;
  /** The write is in flight: the sheet stays up, and neither button can be tapped. */
  busy?: boolean;
  /** Going ahead can't be done just now; the sheet says why. "Not now" still works. */
  disabled?: boolean;
  onYes: () => void;
  /** "Not now", Escape, or a tap on the dimmed page. */
  onBack: () => void;
}

/** SettingUp takes `what` alone: the loading line without the failure. */
export interface WaitingProps {
  loaded: { name: "loading" } | { name: "failed" };
  /** What is loading, in the screen's words: "tonight" makes "Loading tonight…". Default: "Loading…". */
  what?: string;
  /** Default: "We couldn't fetch that. Check your connection and reload." */
  failed?: string;
}

/** Whether the player is on the list for the night, before check-in opens. */
export interface ListCardProps {
  /** Not on the list yet, on a night with room or a full one: the one red thing on the screen. */
  waitingOnYou: boolean;
  /** The state in words: "Not on the list yet", "On the list", "On the waitlist". */
  label: string;
  /** A tick before the label: on the list. */
  tick?: boolean;
  /** A line between the label and the sentence, straight after a first profile save. */
  first?: ReactNode;
  /** The card's sentence, read out when it changes. */
  line: string;
  /** The card's one action, and anything else it says. */
  children?: ReactNode;
}

/** "Updated just now" or a red dot and "Live", and "Look again" as a refresh icon, on a screen that keeps itself up to date. */
export interface UpdatedProps {
  /** When what is shown was read. */
  updatedAt: number | null;
  /** The last look failed. */
  stale: boolean;
  /** The time now, by the clock updatedAt was read from. */
  now: number;
  /** Looks again now, as the timer does. */
  lookAgain: () => Promise<unknown>;
  /** Whether the line says the out-of-date sentence itself. Default true; the Tonight screen and the organizer's night page say it elsewhere. */
  saysStale?: boolean;
}
