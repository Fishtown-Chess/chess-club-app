// The marks a text of the wording may hold, and what each stands for. wording/types.ts lists them for
// whoever writes the words; Words.tsx draws them; this file is the part with no React in it.
import { DEFAULT_INITIAL_RATING } from "@fscc/rules";
import { theClub } from "../club/club";
import type { Text } from "./types";
import { theWording } from "./wording";

/** A link, or one of the names in braces. Anything else in braces or brackets is left as it was written. */
export const MARK = /\[([^\]]+)\]\(([^)\s]+)\)|\{(club|email|email-breaks|age|starting-rating)\}/g;

/** What a name in braces stands for when it is only words. */
export function named(name: string, club: { name: string; contactEmail: string }): string {
  if (name === "club") return club.name;
  if (name === "age") return String(theWording().terms.minimumAge);
  if (name === "starting-rating") return String(DEFAULT_INITIAL_RATING);
  return club.contactEmail;
}

/** A text as words alone, for somewhere that can't hold a link: a link is its label, a name what it stands for. */
export function plainWords(text: Text): string {
  return text.replace(MARK, (_whole, label: string | undefined, _to, name: string | undefined) => label ?? named(name ?? "", theClub()));
}
