import { useMemo } from "react";
import { Link } from "react-router";
import type { BlogStore } from "../blog/blog";
import { useClub } from "../club/useClub";
import { describeNight, type EventStore, type UpcomingNight } from "../events/events";
import { useLoaded } from "../lib/useLoaded";
import { SettingUp, Waiting } from "../lib/Waiting";
import { ClubPages } from "../terms/ClubPages";
import { theWording } from "../wording/wording";
import { Words } from "../wording/Words";
import { WhoWeAreRow } from "./About";
import { NewestPost } from "./Blog";
import { HowANightWorksRow } from "./HowItWorks";
import { FULL_LINE, MeetupCard } from "./MeetupCard";

const realNow = () => new Date();
const NO_NIGHTS: () => Promise<UpcomingNight[]> = () => Promise.resolve([]);

/** One meetup: the card, then the one thing to do, which for a visitor is signing in first. */
function NightCard({ night, first, now }: { night: UpcomingNight; first: boolean; now: Date }) {
  const full = night.spacesLeft === 0;
  return (
    // Under a meetup's own name the format line keeps "Competitive" and "Casual", where the app's other
    // words say "league" and "social": the name above it already says which kind it is.
    <MeetupCard
      night={night}
      now={now}
      coming={night.coming}
      spaces={night.spaces}
      format={`${night.format === "swiss" ? "Competitive. " : ""}${describeNight(night)}`}
    >
      {full && <p className="muted">{FULL_LINE}</p>}
      {/* Signing in comes first, then the home screen has this night with the same button. */}
      <Link className={first ? "button button-primary" : "button"} to="/sign-in" state={{ from: "/" }}>
        {full ? "Join the waitlist" : "Count me in"}
      </Link>
    </MeetupCard>
  );
}

/**
 * The club's front door for someone who isn't signed in: the club's own lines, then the next meetups,
 * each with who's coming and "Count me in". How a night works and who we are are a row each that
 * opens where it is, so this page stays short and nobody leaves it to read them. The meetups
 * are the one thing a visitor may read from the database. Under them, the blog's newest post as
 * one row, when the club has a blog: words that came with the site, not from the database.
 */
export function Landing({ events, blog = null, now = realNow }: { events: EventStore | null; blog?: BlogStore | null; now?: () => Date }) {
  const read = useMemo(() => (events?.loadUpcoming ? () => events.loadUpcoming!() : NO_NIGHTS), [events]);
  const loaded = useLoaded(read, "the next meetups");
  const today = now();
  const club = useClub();
  const { promise, tagline } = theWording().landing;
  return (
    <section className="tonight landing">
      <div className="landing-intro">
        <h1>{club.name}</h1>
        {/* The club's promise, if it has one, set as the line under the name. */}
        {promise !== undefined && (
          <p className="landing-promise">
            <Words>{promise}</Words>
          </p>
        )}
        <p className="muted">
          <Words>{tagline}</Words>
        </p>
      </div>

      <section className="landing-section" aria-labelledby="landing-nights">
        <h2 className="label" id="landing-nights">
          Next meetups
        </h2>
        {loaded.name === "loading" ? (
          <SettingUp what="the next meetups" />
        ) : loaded.name === "failed" ? (
          <Waiting loaded={loaded} />
        ) : loaded.value.length === 0 ? (
          <p className="muted">No meetup is up yet. When an organizer opens the next one, it shows up here.</p>
        ) : (
          <>
            <ul className="landing-nights">
              {loaded.value.map((night, index) => (
                <NightCard key={night.id} night={night} first={index === 0} now={today} />
              ))}
            </ul>
            <p className="small muted">Signing up asks for your email. We send you a code, and that&apos;s it.</p>
          </>
        )}
      </section>

      <NewestPost blog={blog} />

      <div className="fold-rows">
        <HowANightWorksRow />
        <WhoWeAreRow />
      </div>

      <ClubPages />
    </section>
  );
}
