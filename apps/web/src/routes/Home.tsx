// The home screen: tonight's night (Tonight.tsx), and whatever the club has to ask or tell the
// player (HomeCards.tsx, and SeasonOverCard.tsx once a season's trophies are awarded). The cards go after the player's next move (checking in, their
// board), so they never push it down the screen. The two read on their own.
import { useMemo, useState } from "react";
import type { EventStore } from "../events/events";
import type { FeedbackStore } from "../feedback/feedback";
import type { LeagueStore } from "../leagues/leagues";
import type { TrophyStore } from "../trophies/trophies";
import { RoleTakenLine } from "./guards";
import { HomeCards } from "./HomeCards";
import { tellWhenTheNightCloses } from "./night-closes";
import { SeasonOverCard } from "./SeasonOverCard";
import { Tonight } from "./Tonight";

interface Props {
  /** Null only in a build with no Supabase settings, where nobody can be signed in. */
  events: EventStore | null;
  feedback: FeedbackStore | null;
  /** The leagues, so the night names its league for a player in more than one. */
  leagues?: LeagueStore | null;
  /** A season's trophies: the card that points to a reveal the player has not watched. */
  trophies?: TrophyStore | null;
}

/** Use inside RequireSession. */
export function Home({ events, feedback, leagues = null, trophies = null }: Props) {
  // How many nights this screen has seen close. The cards look again each time it goes up.
  const [closings, setClosings] = useState(0);
  const watched = useMemo(() => (events ? tellWhenTheNightCloses(events, () => setClosings((count) => count + 1)) : null), [events]);
  return (
    <>
      {/* Sent here from the organizer's pages because an admin took the role away: the one line that says why. */}
      <RoleTakenLine />
      <Tonight events={watched} leagues={leagues} cards={
          <>
            <HomeCards feedback={feedback} lookAgain={closings} />
            <SeasonOverCard trophies={trophies} />
          </>
        } />
    </>
  );
}
