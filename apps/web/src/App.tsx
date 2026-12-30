import { lazy, Suspense, useRef } from "react";
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation } from "react-router";
import { AuthProvider } from "./auth/session";
import { useClub } from "./club/useClub";
import { useAuth, type SessionSource, type SignInMethods } from "./auth/auth";
import type { ReturnError } from "./auth/return-error";
import { canOrganize, isAdmin } from "./auth/roles";
import { isSuspended, type BanStore } from "./bans/bans";
import { BLOG_NAME, BLOG_PATH, type BlogStore } from "./blog/blog";
import { UNSUBSCRIBE_PATH, type CalendarStore } from "./calendar/calendar";
import type { LeagueStore } from "./leagues/leagues";
import type { CameBackStore } from "./came-back/came-back";
import type { EventStore } from "./events/events";
import { FIRST_RUN_PATH } from "./first-run/first-run";
import { HowTonightWorks } from "./first-run/HowTonightWorks";
import type { FeedbackStore } from "./feedback/feedback";
import type { ClubFunctions } from "./functions/functions";
import { initialsOf } from "./lib/initials";
import { Icon } from "./lib/Icon";
import { YOUR_GAMES_PATH, YourGames } from "./routes/YourGames";
import { Menu } from "./menu/MenuSheet";
import { RUNNING_LABEL } from "./menu/menu";
import { usePageViews } from "./lib/page-views";
import { usePage } from "./lib/usePage";
import { usePrintUnfolded } from "./lib/usePrintUnfolded";
import type { OrganizerStore } from "./organize/organize";
import type { PeopleStore } from "./people/people";
import { needsProfile, type ProfileStore } from "./profile/profile";
import { ROSTER_PATH, type RosterStore } from "./roster/roster";
import type { TrophyStore } from "./trophies/trophies";
import { RequireMember, RequireName, RequireRole, RequireSession, RequireSignedOut } from "./routes/guards";
import { About } from "./routes/About";
import { Blog, BlogPost } from "./routes/Blog";
import { Home } from "./routes/Home";
import { HowItWorks } from "./routes/HowItWorks";
import { Landing } from "./routes/Landing";
import { Me } from "./routes/Me";
import { NightRoute, PastNights } from "./routes/Nights";
import { PlayerCardRoute } from "./routes/PlayerCard";
import { SettingUp } from "./lib/Waiting";
import { Faq } from "./routes/Faq";
import { Privacy } from "./routes/Privacy";
import { Roster } from "./routes/Roster";
import { Rules } from "./routes/Rules";
import { SeasonRoute } from "./routes/Season";
import { LadderRoute } from "./routes/Ladder";
import { LeagueRoute } from "./routes/League";
import { Unsubscribe } from "./routes/Unsubscribe";
import { SignIn } from "./routes/SignIn";
import { Terms } from "./routes/Terms";
import { ABOUT_PATH, FAQ_PATH, HOW_PATH, needsAgreement, RULES_PATH, TERMS_PATH } from "./terms/terms";
import { RecheckList, ShareTonight, useNotOnList } from "./lib/useNotOnList";
import { NotOnListStrip } from "./routes/NotOnList";

// The organizer's, the admin's and the big screen's code loads when one of them is opened, so a
// player's phone at the door doesn't fetch it. Each is a named export, given as the default.
const OrganizeHome = lazy(() => import("./routes/organize/Organize").then((m) => ({ default: m.OrganizeHome })));
const NightFormRoute = lazy(() => import("./routes/organize/NightForm").then((m) => ({ default: m.NightFormRoute })));
const SeasonFormRoute = lazy(() => import("./routes/organize/SeasonForm").then((m) => ({ default: m.SeasonFormRoute })));
const LeagueFormRoute = lazy(() => import("./routes/organize/LeagueForm").then((m) => ({ default: m.LeagueFormRoute })));
const OrganizeNightRoute = lazy(() => import("./routes/organize/OrganizeNight").then((m) => ({ default: m.OrganizeNightRoute })));
const WhatPlayersSaid = lazy(() => import("./routes/organize/Feedback").then((m) => ({ default: m.WhatPlayersSaid })));
const CameBack = lazy(() => import("./routes/organize/CameBack").then((m) => ({ default: m.CameBack })));
const FlagConcern = lazy(() => import("./routes/organize/FlagConcern").then((m) => ({ default: m.FlagConcern })));
const DoorSheet = lazy(() => import("./door/DoorSheet").then((m) => ({ default: m.DoorSheet })));
const People = lazy(() => import("./routes/admin/People").then((m) => ({ default: m.People })));
const BigScreenSession = lazy(() => import("./routes/BigScreen").then((m) => ({ default: m.BigScreenSession })));
const BigScreenRoute = lazy(() => import("./routes/BigScreen").then((m) => ({ default: m.BigScreenRoute })));

/** The routes under it load their code when opened, with the app's loading line meanwhile. */
function Later() {
  return (
    <Suspense fallback={<SettingUp />}>
      <Outlet />
    </Suspense>
  );
}

/**
 * The player's initials in a 40px circle at the end of a laptop's header, the link to their profile.
 * The circle is the same size whatever the name. On a phone the
 * profile is the first row of the menu, with the same circle.
 *
 * A screen reader is given the whole name, and nothing else: the circle is hidden from it, and the
 * link is named by the name, which is in the page out of sight. It has no aria-label, so the name
 * is read the same way by anything that reads the page without its styles.
 */
function Who({ name }: { name: string }) {
  return (
    <NavLink to="/me" className="who">
      <span className="who-circle" aria-hidden="true">
        {initialsOf(name)}
      </span>
      {/* Out of sight in a row of links; in the sidebar it is the row's words (styles.css, .who-name). */}
      <span className="visually-hidden who-name">{name}</span>
    </NavLink>
  );
}

// Sign out is not here: it is at the foot of the profile, which the circle opens.
function Header({ notOnList, hasBlog }: { notOnList: boolean; hasBlog: boolean }) {
  const { state } = useAuth();
  const { pathname } = useLocation();
  const session = state.status === "signed-in" ? state.session : null;
  // A new account has one thing to do, on the one page it can reach: choose a name.
  // Until then the header offers no links, which would all lead back there, and does not call the
  // player by the name the database made up. The same while a player is asked to agree to the
  // rules and terms, and while a ban is in force on them: every link would lead back.
  const settingUp = Boolean(
    session?.profile && (needsProfile(session.profile, session.user.id) || needsAgreement(session.profile, session.user.id)),
  ) || isSuspended(session?.suspended, new Date());
  const name = session?.profile?.displayName ?? session?.user.email ?? "";
  const club = useClub();
  return (
    <header className="header">
      <Link to="/" className="brand">
        <img src="/favicon.svg" alt="" width={40} height={28} />
        <span className="label">{club.name.toUpperCase()}</span>
      </Link>
      {/* The links are a laptop's: below 900px this is display: none, out of a
          screen reader's hearing too, and the menu's button is there in its place. From 900px the
          header is a sidebar down the left of the window, each link an icon and
          its word, with the player's own row at its foot. It has room for Past nights, which a phone
          has in its menu, and for a heading over an organizer's and an admin's links. */}
      {session && !settingUp && (
        <nav aria-label="Main" className="nav nav-row">
          {/* Named for what the screen is: the next meetup, whenever it is (it was "Tonight"). */}
          <NavLink to="/" end className="nav-tonight">
            <Icon name="meetup" />
            Meetup
            {/* A pull back to the card while the player hasn't said they're coming. The space
                keeps the link's name two words apart, "Meetup Action needed", in every reader:
                Chrome adds one between the word and the dot's label, jsdom does not. On screen it
                is the end of the line, so it takes no room. */}
            {notOnList && (
              <>
                {" "}
                <span className="nav-dot" role="img" aria-label="Action needed" />
              </>
            )}
          </NavLink>
          <NavLink to="/season">
            <Icon name="season" />
            Season
          </NavLink>
          {/* Everyone in the club: for every role, so it sits with the player's own links. */}
          <NavLink to={ROSTER_PATH}>
            <Icon name="roster" />
            Roster
          </NavLink>
          <NavLink to="/nights">
            <Icon name="history" />
            Past meetups
          </NavLink>
          {/* The club's posts, when it has written any: for every role, and last of the player's own links. */}
          {hasBlog && (
            <NavLink to={BLOG_PATH}>
              <Icon name="blog" />
              {BLOG_NAME}
            </NavLink>
          )}
          {canOrganize(session.roles) && (
            <>
              {/* The menu's heading over the same links (menu/menu.ts). For the eye: the links say what they are. */}
              <span className="nav-heading" aria-hidden="true">
                {RUNNING_LABEL}
              </span>
              <NavLink to="/organize">
                <Icon name="organize" />
                Organize
              </NavLink>
            </>
          )}
          {/* An admin's one tool, by its name and straight to it, as a phone's menu has it.
              It was "Admin", to a page whose one row led here. */}
          {isAdmin(session.roles) && (
            <NavLink to="/admin/people">
              <Icon name="people" />
              People and roles
            </NavLink>
          )}
          <Who name={name} />
        </nav>
      )}
      {/* On a phone the same destinations are behind one button, in a sheet. */}
      {session && !settingUp && <Menu name={name} roles={session.roles} notOnList={notOnList} hasBlog={hasBlog} />}
      {/* Signed out, the way in is where a signed-in player's links are. Signing up is the
          same steps as signing in, so one link says both. Not on the sign-in screen itself. */}
      {state.status === "signed-out" && pathname !== "/sign-in" && (
        <nav aria-label="Main" className="nav">
          {/* The blog is a visitor's to read, so its link is here too when the club has one. */}
          {hasBlog && <NavLink to={BLOG_PATH}>{BLOG_NAME}</NavLink>}
          <NavLink to="/sign-in">Sign in / Sign up</NavLink>
        </nav>
      )}
    </header>
  );
}

// Every screen is shown inside this. usePage gives each one its title in the browser and, after a
// link is followed, puts the keyboard and a screen reader on its heading: no screen does that itself.
function Layout({ events, hasBlog }: { events: EventStore | null; hasBlog: boolean }) {
  const main = useRef<HTMLElement>(null);
  const skipToPage = usePage(main);
  // On paper there is nothing to tap, so what a page folds away is printed open.
  usePrintUnfolded();
  const { pathname } = useLocation();
  // One view counted for each screen, where the build counts them at all.
  usePageViews(pathname);
  // Neither the strip nor the dot on the organizer's and the admin's pages. There
  // the person is running a night, and an organizer running a full night she isn't playing in was
  // asked, in red above the night's own controls, to join its waitlist (rules 1 and 2). The role
  // can't tell running from playing (organizers play too, and any of them may run any night); the
  // page can. Her Tonight card, Season and her profile still ask, and "Can't make it" answers.
  const staffPage = /^\/(organize|admin)(\/|$)/.test(pathname);
  // Nor is the night looked at for them there.
  const { night, ask, recheck, share } = useNotOnList(events, !staffPage);
  const asking = night !== null && !staffPage;
  // Not on the home screen, which has the card, and not on "How the night works", whose one button
  // goes to it.
  const strip = asking && pathname !== "/" && pathname !== FIRST_RUN_PATH;
  return (
    <>
      {/* The keyboard's first stop, past the header's links. Out of sight until it has the focus. */}
      <a className="skip-link" href="#main" onClick={skipToPage}>
        Skip to the main content
      </a>
      <Header notOnList={asking} hasBlog={hasBlog} />
      {strip && <NotOnListStrip night={night} ask={ask} />}
      <main className="shell" id="main" ref={main} tabIndex={-1}>
        <RecheckList.Provider value={recheck}>
          <ShareTonight.Provider value={share}>
            <Outlet />
          </ShareTonight.Provider>
        </RecheckList.Provider>
      </main>
    </>
  );
}

// An address that leads nowhere. Under /admin it is behind the admin guard like the rest.
// It always has a way on: to tonight, as the header's first tab is named, or to the sign-in
// screen for someone signed out, who has no links in the header to fall back on.
function NotHere() {
  const { state } = useAuth();
  return (
    <section className="tonight">
      <h1>Not here</h1>
      <p className="muted">That page doesn&apos;t exist.</p>
      <p>{state.status === "signed-out" ? <Link to="/sign-in">Sign in</Link> : <Link to="/">Meetup</Link>}</p>
    </section>
  );
}

interface BackendProps {
  /** How a player signs in. Leave it out for a build with no backend; the screen says sign-in opens soon. */
  signIn?: SignInMethods | null;
  /** Set when this page load is a sign-in link or Google coming back with an error. */
  returnError?: ReturnError | null;
  /** Where profiles are kept. Left out, like signIn, in a build with no backend. */
  profiles?: ProfileStore | null;
  /** Where nights are kept. Left out, like signIn, in a build with no backend. */
  events?: EventStore | null;
  /** The edge functions: pairing a round and closing a night. Left out in a build with no backend. */
  functions?: ClubFunctions | null;
  /** What organizers write: seasons, nights, check-ins and results. Left out in a build with no backend. */
  organize?: OrganizerStore | null;
  /** Everyone's role, for the admin's people screen. Left out in a build with no backend. */
  people?: PeopleStore | null;
  /** What players say about a night, and the club's note back. Left out in a build with no backend. */
  feedback?: FeedbackStore | null;
  /** Who was new each night and who came back, for organizers. Left out in a build with no backend. */
  cameBack?: CameBackStore | null;
  /** Bans, for admins, and the concerns organizers flag. Left out in a build with no backend. */
  bans?: BanStore | null;
  /** The calendar feed and the emails' unsubscribe page. Left out in a build with no backend. */
  calendar?: CalendarStore | null;
  /** The leagues, their pages and the league form. Left out in a build with no backend. */
  leagues?: LeagueStore | null;
  /** Everyone in the club, by name. Left out in a build with no backend. */
  roster?: RosterStore | null;
  /** A season's trophies and awards. Left out in a build with no backend. */
  trophies?: TrophyStore | null;
  /** The blog's posts, or null for a club that has written none: then no link leads to a blog and it has no page. */
  blog?: BlogStore | null;
}

/**
 * Every address the app has a screen at. It calls no hook and only returns the routes, so that
 * addresses.test.tsx can read the paths out of it and hold the build's list of them to these.
 */
export function AppRoutes({
  signIn = null,
  returnError = null,
  profiles = null,
  events = null,
  functions = null,
  organize = null,
  people = null,
  feedback = null,
  cameBack = null,
  bans = null,
  calendar = null,
  leagues = null,
  roster = null,
  trophies = null,
  blog = null,
}: BackendProps) {
  return (
    <Routes>
      <Route element={<Layout events={events} hasBlog={blog !== null} />}>
        {/* Readable signed in or out: it is the privacy link on Google's consent screen. */}
        <Route path="privacy" element={<Privacy />} />
        {/* How we play, and the terms of use: readable signed in or out, like the privacy page. */}
        <Route path={RULES_PATH.slice(1)} element={<Rules />} />
        <Route path={TERMS_PATH.slice(1)} element={<Terms />} />
        {/* How a night works, and who we are: the homepage's two pages, readable signed in or out. */}
        <Route path={HOW_PATH.slice(1)} element={<HowItWorks />} />
        <Route path={ABOUT_PATH.slice(1)} element={<About />} />
        {/* Questions people ask: for a first-timer, so readable before they have an account. */}
        {/* The blog: the club's posts, readable signed in or out. A club with no posts has no such page. */}
        {blog && <Route path={BLOG_PATH.slice(1)} element={<Blog blog={blog} />} />}
        {blog && <Route path={`${BLOG_PATH.slice(1)}/:slug`} element={<BlogPost blog={blog} />} />}
        <Route path={FAQ_PATH.slice(1)} element={<Faq />} />
        {/* Where a calendar email's "Stop calendar emails" lands: signed in or out, the link's secret says whose. */}
        <Route path={UNSUBSCRIBE_PATH.slice(1)} element={<Unsubscribe calendar={calendar} />} />
        <Route element={<RequireSignedOut />}>
          <Route path="sign-in" element={<SignIn signIn={signIn} returnError={returnError} />} />
        </Route>
        {/* Signed out, "/" is the club's homepage, with the next nights on it; but a sign-in
            link that came back with an error goes to sign in, which says what went wrong. */}
        <Route element={<RequireSession profiles={profiles} front={returnError ? null : <Landing events={events} blog={blog} />} />}>
          <Route path="me" element={<Me profiles={profiles} calendar={calendar} trophies={trophies} />} />
          <Route element={<RequireName />}>
            <Route index element={<Home events={events} feedback={feedback} leagues={leagues} trophies={trophies} />} />
            {/* The player's games on a page of their own, which a phone's profile leads to. */}
            <Route path={YOUR_GAMES_PATH.slice(1)} element={<YourGames profiles={profiles} />} />
            {/* A new account's step after its first save of the profile. */}
            <Route path={FIRST_RUN_PATH.slice(1)} element={<HowTonightWorks events={events} />} />
            <Route path="nights" element={<PastNights events={events} />} />
            {/* About other members, so not for an account that has never checked in. */}
            <Route element={<RequireMember />}>
              <Route path="nights/:id" element={<NightRoute events={events} />} />
              <Route path="season" element={<SeasonRoute events={events} leagues={leagues} trophies={trophies} />} />
              <Route path="season/:id" element={<SeasonRoute events={events} leagues={leagues} trophies={trophies} />} />
              <Route path="season/:id/ladder" element={<LadderRoute events={events} />} />
              {/* Everyone in the club, by name. */}
              <Route path={ROSTER_PATH.slice(1)} element={<Roster roster={roster} />} />
              {/* Any player's card, opened from a name. */}
              <Route path="players/:id" element={<PlayerCardRoute profiles={profiles} trophies={trophies} />} />
            </Route>
            <Route path="leagues/:slug" element={<LeagueRoute leagues={leagues} />} />
            <Route element={<RequireRole allow={canOrganize} />}>
              <Route element={<Later />}>
                <Route path="organize" element={<OrganizeHome organize={organize} events={events} leagues={leagues} />} />
                <Route path="organize/nights/new" element={<NightFormRoute organize={organize} events={events} leagues={leagues} />} />
                <Route path="organize/nights/:id/edit" element={<NightFormRoute organize={organize} events={events} leagues={leagues} />} />
                <Route
                  path="organize/nights/:id"
                  element={<OrganizeNightRoute organize={organize} events={events} functions={functions} leagues={leagues} />}
                />
                <Route path="organize/seasons/new" element={<SeasonFormRoute organize={organize} events={events} leagues={leagues} />} />
                <Route path="organize/seasons/:id" element={<SeasonFormRoute organize={organize} events={events} leagues={leagues} />} />
                <Route path="organize/leagues/new" element={<LeagueFormRoute leagues={leagues} organize={organize} />} />
                <Route path="organize/leagues/:slug" element={<LeagueFormRoute leagues={leagues} organize={organize} />} />
                <Route path="organize/door" element={<DoorSheet />} />
                <Route path="organize/feedback" element={<WhatPlayersSaid feedback={feedback} />} />
                <Route path="organize/came-back" element={<CameBack cameBack={cameBack} />} />
                <Route path="organize/concern" element={<FlagConcern organize={organize} bans={bans} />} />
              </Route>
            </Route>
            <Route element={<RequireRole allow={isAdmin} />}>
              <Route element={<Later />}>
                {/* The admin's start was a page with one row: its address goes to
                    the people screen, so an old link still lands somewhere useful. */}
                <Route path="admin" element={<Navigate to="/admin/people" replace />} />
                <Route path="admin/people" element={<People people={people} bans={bans} />} />
              </Route>
              <Route path="admin/*" element={<NotHere />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<NotHere />} />
      </Route>
      {/* The big screen has no header or navigation: it is for a TV at the front of the room.
          It is behind sign-in like the rest, with a guard of its own that says so if the session ends. */}
      <Route element={<Later />}>
        <Route element={<BigScreenSession />}>
          <Route element={<RequireName />}>
            <Route path="nights/:id/big-screen" element={<BigScreenRoute events={events} />} />
          </Route>
        </Route>
      </Route>
    </Routes>
  );
}

export function App({ source, ...backend }: { source: SessionSource } & BackendProps) {
  return (
    <AuthProvider source={source}>
      <AppRoutes {...backend} />
    </AuthProvider>
  );
}
