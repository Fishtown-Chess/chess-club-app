import { useSyncExternalStore } from "react";
import { theClub, watchClub, type Club } from "./club";

/** The club, for a screen that shows its name or address: it draws again if the club changes. */
export function useClub(): Club {
  return useSyncExternalStore(watchClub, theClub);
}
