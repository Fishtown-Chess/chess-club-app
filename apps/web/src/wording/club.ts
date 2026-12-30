// Where the build picks each piece of wording. "@club/wording/rules" is club/wording/rules.ts at the
// top of the repository when that file exists, and src/club-defaults/wording/rules.ts when it does
// not: the "@club/*" line of tsconfig.json says so, for TypeScript and for Vite alike. Naming the
// pieces here, against the Wording type, is what makes a club's file of the wrong shape fail typecheck.
import { about } from "@club/wording/about";
import { faq } from "@club/wording/faq";
import { landing } from "@club/wording/landing";
import { leaving } from "@club/wording/leaving";
import { privacy } from "@club/wording/privacy";
import { rules } from "@club/wording/rules";
import { terms } from "@club/wording/terms";
import type { Wording } from "./types";

export const CLUB_WORDING: Wording = { landing, about, rules, terms, privacy, leaving, faq };
