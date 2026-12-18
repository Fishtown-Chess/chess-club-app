// The theme this build was made with. "@club/theme/theme.json" is club/theme/theme.json at the top
// of the repository when that file exists and src/club-defaults/theme/theme.json when it does not,
// by the "@club/*" line of tsconfig.json. Naming it here against the Theme type is what makes a
// club's file of the wrong shape fail typecheck.
import theme from "@club/theme/theme.json";
import { shown } from "../door/door";
import type { Theme } from "./types";

export const THEME: Theme = theme;

/** The site's front door, which the door code holds. */
export const CLUB_ADDRESS = THEME.address;

/** The address as a person reads and types it: no scheme, no trailing slash. */
export const CLUB_ADDRESS_SHOWN = shown(CLUB_ADDRESS);

/** The label at the top of the door sheet: the club's name, in capitals. */
export const DOOR_LABEL = THEME.name.toUpperCase();
