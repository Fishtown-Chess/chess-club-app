// The night the home screen shows the club's cards with (HomeCards.tsx), which Tonight says. The
// question "How was tonight?" names the night it asks about when that is another one: under the
// card of a second night that evening, "tonight" read as that night.
import { createContext } from "react";

/** The id of the night on the home screen, or null when there is none. */
export const NightOnScreen = createContext<string | null>(null);
