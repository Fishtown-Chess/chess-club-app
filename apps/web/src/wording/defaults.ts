// The core's own wording, every piece: what a checkout with no club/ folder reads, and what the tests read.
import { about } from "../club-defaults/wording/about";
import { faq } from "../club-defaults/wording/faq";
import { landing } from "../club-defaults/wording/landing";
import { leaving } from "../club-defaults/wording/leaving";
import { privacy } from "../club-defaults/wording/privacy";
import { rules } from "../club-defaults/wording/rules";
import { terms } from "../club-defaults/wording/terms";
import type { Wording } from "./types";

export const DEFAULT_WORDING: Wording = { landing, about, rules, terms, privacy, leaving, faq };
