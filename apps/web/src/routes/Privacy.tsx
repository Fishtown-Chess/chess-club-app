import { botCheckOn, pageViewsOn, roomsOn } from "../lib/switched-on";
import { OnThisPage } from "../lib/OnThisPage";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { ACCOUNT_REMOVAL_DAYS } from "../account/account";
import { useAuth } from "../auth/auth";
import { ClubPages } from "../terms/ClubPages";
import { useClub } from "../club/useClub";
import { useScrollToAnchor } from "../terms/useScrollToAnchor";
import type { PrivacyWording } from "../wording/types";
import { theWording } from "../wording/wording";
import { Words } from "../wording/Words";

interface Service {
  name: string;
  does: string;
  policy: string;
}

/**
 * The services that handle players' data for a club that deploys the app as the repository does, each
 * with its own privacy policy. The page lists them in this order, with the club's mailbox third.
 */
const SUPABASE = { name: "Supabase", does: "holds the database and runs sign-in.", policy: "https://supabase.com/privacy" };
const RESEND = { name: "Resend", does: "sends the sign-in email, and the emails about meetups you sign up for.", policy: "https://resend.com/legal/privacy-policy" };
/** What the service the club's own address is with does. Which service that is, the club says. */
const MAILBOX_DOES = "receives what you write to the club's email address.";
const OTHER_SERVICES = [
  { name: "Cloudflare", does: "serves the website, so it sees the address your device connects from.", policy: "https://www.cloudflare.com/privacypolicy/" },
  {
    name: "GitHub",
    does: "keeps the database backups, locked so only the club's admins can open them, for 35 days.",
    policy: "https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement",
  },
  { name: "Google", does: "only if you choose to sign in with Google, once that is offered.", policy: "https://policies.google.com/privacy" },
] as const;

/** What Cloudflare also does while the bot check on sign-in is on. */
const BOT_CHECK = " When you ask for a sign-in email, it also checks that a person and not a script is asking.";

/** What Cloudflare also does while the build has the meetup rooms. */
const ROOMS = " At a social meetup where the app finds games, it also holds who is looking for one, until the meetup closes.";

/** Named only while the build counts page views. */
const GOATCOUNTER = {
  name: "GoatCounter",
  does: "counts which screens are opened, with every id taken out of the address, and the site a visitor came from. It sets no cookie and is sent nothing about who you are.",
  policy: "https://www.goatcounter.com/help/privacy",
};

/**
 * The services as this build and this club use them: where the database keeps its data and who the
 * club's address is with are the club's to say, and the bot check and page views are named only while
 * they are on.
 */
function servicesNow({ storedIn, mailbox }: PrivacyWording): readonly Service[] {
  const services: Service[] = [
    storedIn === undefined ? SUPABASE : { ...SUPABASE, does: `${SUPABASE.does} The data is stored in ${storedIn}.` },
    RESEND,
    ...(mailbox ? [{ ...mailbox, does: MAILBOX_DOES }] : []),
    ...OTHER_SERVICES.map((service) =>
      service.name === "Cloudflare" ? { ...service, does: service.does + (botCheckOn() ? BOT_CHECK : "") + (roomsOn() ? ROOMS : "") } : service,
    ),
  ];
  return pageViewsOn() ? [...services, GOATCOUNTER] : services;
}

/**
 * "What we keep about you", as a standard privacy notice: what the club keeps and who reads it, in plain words, readable without signing in, so
 * it can be the privacy link on Google's consent screen. Each line has to stay true of the
 * database: what the tables hold, what the policies in supabase/migrations let people read, what
 * organizers can change and what the audit log records. Change them together. The few lines only a
 * club can write (who it is, its age line, where its data is kept and who its address is with) are
 * the privacy piece of the wording. What goes with an account and what stays are the leaving piece,
 * which the question behind "Delete my account" reads too, so the two say the same.
 *
 * Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
 *
 * The address is the club's one address, the same as on /rules and the suspended screen, unless
 * another is handed in. A null contactEmail sends people to an organizer instead.
 */
export function Privacy({ contactEmail: given }: { contactEmail?: string | null }) {
  const club = useClub();
  const contactEmail = given === undefined ? club.contactEmail : given;
  const { state } = useAuth();
  const wording = theWording();
  // A suspended player is sent to "How long, and how to leave".
  useScrollToAnchor();
  const ask =
    contactEmail === null ? (
      "ask an organizer at a club meetup"
    ) : (
      <>
        ask an organizer at a club meetup, or write to{" "}
        {/* Broken after the @ if it has to be, as on the suspended screen: on a small phone the
            address is wider than the line, and would otherwise break inside a word. The label is
            the address as it reads, since the break could be read out as a space. */}
        <a href={`mailto:${contactEmail}`} aria-label={contactEmail}>
          {contactEmail.split("@")[0]}@<wbr />
          {contactEmail.split("@")[1]}
        </a>
      </>
    );

  const section = (id: string, title: string, body: ReactNode) => (
    <section aria-labelledby={`privacy-${id}`}>
      <h2 className="label" id={`privacy-${id}`}>
        {title}
      </h2>
      {body}
    </section>
  );

  return (
    <article className="privacy">
      <p className="label">Privacy notice</p>
      <h1>What we keep about you</h1>
      <p>
        The club&apos;s app keeps a little about each player, so it can pair you and keep the table. This is all of
        it, why, who can see it, and how to have it removed.
      </p>
      <OnThisPage />

      {section(
        "who",
        "Who we are",
        <p>
          <Words>{wording.privacy.who}</Words>
        </p>,
      )}

      {section(
        "keep",
        "What we keep",
        <>
          <ul>
            <li>
              Your email address. You sign in with it, and the app emails you about the meetups you sign up for unless
              you turn that off. We use it for nothing else. Our sign-in service keeps it, with when you last signed in.
            </li>
            <li>
              The name you choose. It goes on the pairings. If you sign in with Google, you start with the name on your
              Google account, and you can change it.
            </li>
            <li>A rating from somewhere else, if you give us one, and where it&apos;s from.</li>
            <li>
              How you heard about the club, if you told us when you joined: Instagram, Reddit, a friend, walking by, or
              somewhere else. We ask once, and you can skip it.
            </li>
            <li>
              The meetups you said you&apos;d come to, and the ones you checked in at. And when you first checked in to
              one: from then on you see other players.
            </li>
            <li>If you signed up for a whole season, and when.</li>
            <li>
              The meetups you said you can&apos;t make it to, and when you said it, so the app doesn&apos;t ask you
              again. It goes if you say you&apos;re coming after all, or the meetup moves to another time or place.
            </li>
            <li>
              If a meetup is full when you say you&apos;re coming, your place on its waitlist, and when you got a space.
            </li>
            <li>Any round of a meetup you asked to sit out with a bye, but not why.</li>
            <li>
              Your games: who you played, the result, and what you reported about each one, such as a result, a
              dispute or an opponent who didn&apos;t show. On a social meetup, only who you played, at which board and
              when: no result.
            </li>
            {roomsOn() && (
              <li>
                At a social meetup where the app finds games, only while the meetup is on: that you are looking for a
                game, since when, and the board you wait at. A board you marked in use. How many times you said a board
                was in use or that nobody came. And for half a minute, each tap that changed who plays or waits where,
                so it can be taken back. None of this is put in the database. It is forgotten when the meetup closes,
                or 12 hours after the last tap if nobody closes it.
              </li>
            )}
            <li>Your club rating, how it moved after each game, and your place and points at each meetup and in the season.</li>
            <li>Whether you chose to hide your rating from other players.</li>
            <li>Whether you turned off the card at the end of each meetup, and whether you turned off calendar emails.</li>
            <li>
              Two secret codes for your calendar: one in your calendar&apos;s address, and one in the links in the emails
              we send you. And a list of those emails: which meetup or season each was about, what kind it was, and when
              it went.
            </li>
            <li>
              How you said a meetup went, when the app asks after it and you answer, and the line you added if you added
              one. We keep these without your name.
            </li>
            <li>
              Whether you&apos;ve answered or skipped that question for a meetup, and whether you&apos;ve closed a note
              from the club, so the app asks once and shows a note once.
            </li>
            <li>
              Which version of how we play and the terms of use you agreed to, and when, so the app asks you again only
              when they change. Ticking the box also says you&apos;re {wording.terms.minimumAge} or older; we don&apos;t keep your age.
            </li>
            <li>
              If an admin suspends you from the club: when it started, when it ends or that it lasts until they lift it,
              who decided, why, and which of the rules of how we play it was about. And any concern an organizer flagged
              about you for the admins: what they wrote, who wrote it and when.
            </li>
            <li>
              What comes with using any website: the address your device connects from, your browser, and when you
              signed in. The services below keep it in their own logs for a limited time.
            </li>
          </ul>
          <p>That&apos;s everything. No phone number, no address, no birthday.</p>
        </>,
      )}

      {section(
        "why",
        "Why we keep it",
        <p>
          Only to run club meetups: to sign you in, pair you, record results, work out ratings and tables, and keep the
          club safe. Never for advertising, profiling or selling.
        </p>,
      )}

      {section(
        "see",
        "Who can see it",
        <ul>
          <li>
            You have to sign in to see anything about a player. Someone who isn&apos;t signed in can read the
            homepage, how a meetup works, who we are, this page, how we play, the terms of use, the questions
            people ask, the sign-in screen and the page that turns calendar emails off, and nothing else. The one
            exception is your calendar&apos;s address, below.
          </li>
          <li>
            The homepage lists the next meetups for anyone: the name, day, time and place, the format, and how many
            are coming and how many spaces the meetup has, as numbers. Never who is coming.
          </li>
          <li>
            Players who have checked in to a meetup can see your name, your games and results, the tables, and who is
            coming to each meetup and who checked in. They can see your club rating and the rating you gave us too,
            unless you hide them. And they can see a round you asked to sit out. A new account that hasn&apos;t been
            to a meetup yet sees how many are coming, as a number, and no names. A suspended player sees none of it.
          </li>
          <li>
            Who is on a meetup&apos;s waitlist, and in what order, is seen by players who have been to a meetup, as who
            is coming is. So is who signed up for a whole season.
          </li>
          {roomsOn() && (
            <li>
              At a social meetup where the app finds games, who is looking for a game and the board they wait at is
              seen, while the meetup is on, by players who have been to a meetup, as who checked in is. So is which
              boards are marked in use, but not who marked them. The big screen in the room shows who is waiting, by
              name. Nobody can read the taps in the app.
            </li>
          )}
          <li>
            Your calendar&apos;s address, on your profile, shows the meetups you have a space on, from about three
            months back, to anyone who has the address. It needs no sign-in, so your calendar can read it. Only you
            see it in the app; keep it to yourself. Make a new address on your profile and the old one stops working at
            once, which turns it off.
          </li>
          <li>
            The links in our emails carry your other code. Anyone you forward an email to can use them: to turn your
            calendar emails off, or to open a meetup&apos;s calendar file. They show nothing else about you.
          </li>
          <li>
            That you said you can&apos;t make it to a meetup is seen by you and by organizers and admins, not by other
            players. Organizers also see how many members haven&apos;t said either way, as a number.
          </li>
          <li>
            You can hide your rating on your profile. Then other players can&apos;t see your club rating, how it moved
            after each game, or the rating you gave us: not beside your name, not anywhere in the app, and not by
            asking the club&apos;s database directly. You still see yours on your profile. Organizers still see it,
            marked as hidden, when they check people in, and the app still pairs you by it, exactly as before. Only
            you can turn it on or off.
          </li>
          <li>
            What hiding doesn&apos;t hide: your name, your games, your results, and your place and points, which
            everyone sees as before. And a game moves your opponent&apos;s rating by an amount that depends partly on
            yours. Their rating is theirs to show, so someone who studied your opponents&apos; numbers could make a
            rough guess at yours.
          </li>
          <li>
            Nobody sees your email in the app: not other players, not organizers. Only the people who look after the
            club&apos;s database can.
          </li>
          <li>What you reported about a game is seen by you, your opponent and the organizers.</li>
          <li>
            Organizers can change your name or the rating you gave us, and enter or correct a result. Each time they
            do, it is written down: who did it, when, and what it was before. Nobody can change that record from the
            app.
          </li>
          <li>
            Organizers can also check you in to a meetup, or out of one, and give you a bye for a round or take it back.
            When they give you one or take it back, that is written down too.
          </li>
          <li>
            On a full meetup, an organizer can move you up from the waitlist into a space, or let you in over the
            limit. Each time, that is written down too.
          </li>
          <li>
            Organizers and admins see which meetup was your first with us, and whether you came again within four
            weeks, so they can say hello to people who are new. It is worked out from your check-ins and games each
            time they look. Nothing more is kept for it, and it isn&apos;t shown to players.
          </li>
          <li>
            How you heard about the club is seen by you and by organizers and admins, beside the meetup you first came.
            Other players can&apos;t see it, and nobody can change it from the app.
          </li>
          <li>
            Organizers read how people said a meetup went, and the lines they added. No name comes with an answer, and
            nothing in the app says who gave which: the answers are kept apart from the list of who has answered, and
            only you can read your own line on that list. The people who look after the club&apos;s database could
            try to match the two up. Nobody can from the app.
          </li>
          <li>
            Which version of how we play and the terms of use you agreed to, and when, is yours: other players
            can&apos;t see it. If an organizer changes your profile, the record of that change shows it too.
          </li>
          <li>
            A suspension, its reason and any concern flagged about you are seen only by the club&apos;s admins. You see
            that you&apos;re suspended and until when, but not why; write to the club if you&apos;d like to talk about it.
            If you&apos;re suspended and come to the door, organizers see that you are, and nothing more. Other players
            see none of it. Each suspension, its lifting and each concern is written in the record of changes, which
            only admins can read.
          </li>
        </ul>,
      )}

      {section(
        "services",
        "Services that handle it for us",
        <>
          <ul>
            {servicesNow(wording.privacy).map((service) => (
              <li key={service.name}>
                <a href={service.policy}>{service.name}</a> {service.does}
              </li>
            ))}
          </ul>
          <p>Each one handles it only to provide its service to the club.</p>
        </>,
      )}

      {section(
        "emails",
        "The emails we send",
        <>
          <p>
            Besides the sign-in email you ask for, the app emails you about meetups you sign up for: a confirmation
            when you sign up for a meetup, one email when you sign up for a whole season, a short note when a meetup you
            signed up for moves or is cancelled, and one when a space opens up for you on a meetup you were waiting
            for. We may also send a reminder before a meetup you have a space on. Nothing else, and never anything to
            sell you. Resend sends them for us.
          </p>
          <p>
            To stop them, turn off &ldquo;Send me calendar emails&rdquo; on your profile, or use &ldquo;Stop calendar
            emails&rdquo; at the foot of any of them. Sign-in emails still come when you ask for one.
          </p>
        </>,
      )}

      {section(
        "sell",
        "We never sell or share it",
        <p>
          No ads, no selling your data, and no passing it to venues or anyone else. We would hand something over only if
          the law required it.
        </p>,
      )}

      {section(
        "storage",
        "Cookies and browser storage",
        <>
          <p>
            The app keeps your sign-in in your browser, so you stay signed in, and remembers where you were going while
            you sign in. No tracking, analytics or advertising cookies.{" "}
            {pageViewsOn() && "Page views are counted without one: see the services above. "}
            Clearing your browser&apos;s data signs you out.
          </p>
          <p>
            It also keeps the email you&apos;re waiting on while you sign in, and whether you answered the app&apos;s
            offer to go on your home screen. That last one stays on the phone and is never sent to us.
          </p>
        </>,
      )}

      {section(
        "leave",
        "How long, and how to leave",
        <>
          <p>We keep it while you have an account.</p>
          <p>
            Except a suspension and a concern, which we keep for less: a suspension for a year after it ends, and a
            concern for a year after it was written. Then we delete them, and their words go from the record of
            changes too. The record keeps only that they happened.
          </p>
          <p>
            To leave, delete your account on your profile: &ldquo;Delete my account&rdquo; is at the foot of it. It
            asks you to type your name, signs you out everywhere, and takes back your sign-ups for meetups and seasons
            to come. Then nothing more happens for {ACCOUNT_REMOVAL_DAYS} days. Sign in again in that time and the app
            shows you one page: the day your account goes, and a button to keep it. After {ACCOUNT_REMOVAL_DAYS} days we delete it, and it can&apos;t be brought
            back. Signing in again after that, with the same email or Google account, makes a new, empty account.
          </p>
          <p>
            You can&apos;t delete your account while you&apos;re checked in to a meetup that is still open; do it once
            the meetup closes. Or {ask}, and one of the club&apos;s admins deletes it for you, without the wait.
          </p>
          <p>
            <Words>{wording.leaving.staff}</Words>
          </p>
          <p>
            <Words>{wording.leaving.suspended}</Words> If an admin suspends you during the{" "}
            {ACCOUNT_REMOVAL_DAYS} days, your account stays, and so does the suspension.
          </p>
          <p id="privacy-goes">What goes with your account:</p>
          <ul aria-labelledby="privacy-goes">
            {wording.leaving.goes.map((line) => (
              <li key={line}>
                <Words>{line}</Words>
              </li>
            ))}
          </ul>
          <p id="privacy-stays">What stays:</p>
          <ul aria-labelledby="privacy-stays">
            {wording.leaving.stays.map((line) => (
              <li key={line}>
                <Words>{line}</Words>
              </li>
            ))}
          </ul>
          <p>
            We can&apos;t show you again, or change, what you said about a meetup, because we can&apos;t tell which
            answers were yours. If you wrote a line you want gone, tell an organizer what it said and an admin will
            delete it.
          </p>
          <p>
            While your account waits to be deleted, we keep one more thing: that you asked, when, and the day it goes.
            You see it, and so do the club&apos;s admins. It goes with the account, or when you keep it.
          </p>
          <p>
            Notes other players wrote about a game you played stay as they were written. If one names you, tell us what
            it said and an admin will delete the words.
          </p>
          {/* Supabase's Auth logs last a day on the Free plan. If the project moves to
              Pro, "a day" becomes "a week". Resend keeps sent emails for 30 days on its plans. */}
          <p>
            The services that run the app keep their own short-lived logs. Our sign-in service&apos;s logs can show your
            email for a day after you last signed in, and our email service keeps a record of each email it sent you for
            30 days.
          </p>
          <p>
            We back the database up in case something breaks. Each backup is locked so only the club&apos;s admins can
            open it, and is deleted after 35 days. So for up to 35 days after your account is deleted, a backup can
            still hold what we kept about you.
          </p>
        </>,
      )}

      {section(
        "rights",
        "Your choices",
        <ul>
          <li>See it: your profile, games and ratings are in the app. For a copy of anything else, {ask}.</li>
          <li>
            Correct it: change your name on your profile, and the rating you gave us until your first rated game here.
            After that, ask an organizer.
          </li>
          <li>Hide it: hide your rating from other players on your profile, as above.</li>
          <li>
            Stop the emails: turn off calendar emails on your profile, or with the link in any of them. Turn your
            calendar&apos;s address off by making a new one there.
          </li>
          <li>Delete it: on your profile, or ask us. See how to leave, above.</li>
          <li>We answer within 30 days.</li>
        </ul>,
      )}

      {section(
        "safe",
        "Keeping it safe",
        <p>
          Everything travels encrypted between your phone and the app. Rules in the database decide who can read what,
          organizers&apos; changes are written down, and backups are locked. No system is perfectly safe; if something
          goes wrong that affects your data, we&apos;ll tell you.
        </p>,
      )}

      {section(
        "age",
        "Age",
        <p>
          <Words>{wording.privacy.age}</Words>
        </p>,
      )}

      {section(
        "changes",
        "Changes to this page",
        <p>
          If we change what we keep or who can see it, we change this page first and update the date below. Anything
          else about this, {ask}.
        </p>,
      )}

      <p className="small muted">Last changed {wording.privacy.changed}.</p>
      <ClubPages except="/privacy" />

      {state.status === "signed-out" && (
        <p>
          <Link to="/sign-in">Sign in</Link>
        </p>
      )}
    </article>
  );
}
