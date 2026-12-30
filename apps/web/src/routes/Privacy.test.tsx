import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue } from "../auth/auth";
import { DEMO_CLUB } from "../demo/club";
import { DEFAULT_WORDING } from "../wording/defaults";
import { setWording } from "../wording/wording";
import { Privacy } from "./Privacy";

const CONTACT_EMAIL = DEMO_CLUB.contactEmail;
const AGE = DEFAULT_WORDING.terms.minimumAge;

afterEach(() => {
  setWording(DEFAULT_WORDING);
  vi.unstubAllEnvs();
});

function show(status: "signed-in" | "signed-out", contactEmail: string | null = null) {
  const auth: AuthValue = {
    state:
      status === "signed-in"
        ? {
            status,
            session: { user: { id: "u1", email: "sam@example.com" }, profile: { displayName: "Sam", confirmed: true }, roles: ["player"] },
          }
        : { status },
    refresh: () => Promise.resolve(),
    signOut: () => Promise.resolve(),
  };
  return render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter>
        <Privacy contactEmail={contactEmail} />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe("what we keep about you", () => {
  it("says what is kept, who sees it, and how to leave", () => {
    show("signed-out");
    expect(screen.getByRole("heading", { level: 1, name: "What we keep about you" })).toBeInTheDocument();
    // Every section of the notice, so none can quietly disappear.
    for (const name of [
      "Who we are",
      "What we keep",
      "Why we keep it",
      "Who can see it",
      "Services that handle it for us",
      "The emails we send",
      "We never sell or share it",
      "Cookies and browser storage",
      "How long, and how to leave",
      "Your choices",
      "Keeping it safe",
      "Age",
      "Changes to this page",
    ]) {
      expect(screen.getByRole("heading", { level: 2, name })).toBeInTheDocument();
    }
    expect(screen.getByText(/Nobody sees your email in the app/)).toBeInTheDocument();
    expect(screen.getByText(/The games you played, with your name taken off/)).toBeInTheDocument();
  });

  it("says what the phone keeps, and that the answer about the home screen stays there", () => {
    show("signed-out");
    expect(screen.getByText(/whether you answered the app's offer to go on your home screen\. That last one stays on the phone/)).toBeInTheDocument();
  });

  it("says that \"can't make it\" is kept, until when, and who sees it", () => {
    show("signed-out");
    expect(screen.getByText(/The meetups you said you can.t make it to, and when you said it/)).toHaveTextContent(
      "It goes if you say you're coming after all, or the meetup moves to another time or place.",
    );
    expect(screen.getByText(/That you said you can.t make it to a meetup is seen by you and by organizers and admins/)).toHaveTextContent(
      "not by other players",
    );
  });

  it("says the app emails players about nights, who sends them, and how to stop them", () => {
    show("signed-out");
    const emails = screen.getByRole("region", { name: "The emails we send" });
    expect(emails).toHaveTextContent(
      "a confirmation when you sign up for a meetup, one email when you sign up for a whole season, a short note when a meetup you signed up for moves or is cancelled, and one when a space opens up for you on a meetup you were waiting for",
    );
    expect(emails).toHaveTextContent("We may also send a reminder before a meetup you have a space on. Nothing else, and never anything to sell you.");
    expect(emails).toHaveTextContent("Resend sends them for us.");
    expect(emails).toHaveTextContent("turn off “Send me calendar emails” on your profile, or use “Stop calendar emails” at the foot of any of them");
    expect(screen.getByRole("link", { name: "Resend" }).parentElement).toHaveTextContent("sends the sign-in email, and the emails about meetups you sign up for.");
    expect(screen.getByText(/If you signed up for a whole season, and when/)).toBeInTheDocument();
  });

  it("says what the calendar's address shows, to whom, and how to turn it off", () => {
    show("signed-out");
    const feed = screen.getByText(/^Your calendar.s address, on your profile/);
    expect(feed).toHaveTextContent("shows the meetups you have a space on, from about three months back, to anyone who has the address");
    expect(feed).toHaveTextContent("Make a new address on your profile and the old one stops working at once, which turns it off.");
    expect(screen.getByText(/^The links in our emails carry your other code/)).toHaveTextContent("to turn your calendar emails off, or to open a meetup's calendar file");
    expect(screen.getByText(/and your calendar codes, so your calendar's address stops working\./)).toBeInTheDocument();
  });

  it("says how long a backup keeps what was removed", () => {
    show("signed-out");
    // An encrypted dump, kept for 35 days. The number has to match backup.yml.
    expect(screen.getByText(/deleted after 35 days/)).toBeInTheDocument();
  });

  it("says what is kept of how a night went, and that it has no name on it", () => {
    show("signed-out");
    // night_feedback has no column for a player; night_feedback_done says only who has had a turn.
    expect(screen.getByText(/How you said a meetup went, when the app asks after it and you answer/)).toHaveTextContent(
      "We keep these without your name.",
    );
    expect(screen.getByText(/Whether you.ve answered or skipped that question for a meetup/)).toHaveTextContent(
      "whether you've closed a note from the club",
    );
  });

  it("says who reads the answers, and that nobody in the app can tell who gave which", () => {
    show("signed-out");
    const line = screen.getByText(/Organizers read how people said a meetup went/);
    expect(line).toHaveTextContent("No name comes with an answer, and nothing in the app says who gave which");
    expect(line).toHaveTextContent("only you can read your own line on that list");
    // The honest edge: the database's keepers could line the two tables up.
    expect(line).toHaveTextContent("The people who look after the club's database could try to match the two up. Nobody can from the app.");
  });

  it("says what leaving does with what a player said about a night", () => {
    show("signed-out");
    expect(screen.getByText(/^What you said about a meetup\./)).toHaveTextContent("It never had your name on it, so we can't tell which answers were yours");
    expect(screen.getByText(/We can't show you again, or change, what you said about a meetup/)).toHaveTextContent(
      "tell an organizer what it said and an admin will delete it",
    );
    expect(screen.getByText(/^The list of meetups you answered about, and of notes you closed/)).toBeInTheDocument();
  });

  it("says the notes a player wrote go with the account, and others' stay", () => {
    show("signed-out");
    // remove_player(): their disputes' reasons, claims' notes and club notes go.
    const own = screen.getByText(/^The notes you wrote:/);
    expect(own).toHaveTextContent("why you disputed a result, what you added when you said an opponent didn't show");
    expect(own).toHaveTextContent("any note you posted to the club as an organizer");
    expect(screen.getByText(/^A dispute or a no-show claim you made, without its words/)).toHaveTextContent("as the record of how the game was settled");
    expect(screen.getByText(/^The games you played, with your name taken off/)).toHaveTextContent("They read “Former player”.");
    expect(screen.getByText(/Notes other players wrote about a game you played/)).toHaveTextContent(
      "If one names you, tell us what it said and an admin will delete the words.",
    );
  });

  it("says a social meetup keeps who played whom, and nothing about a line where the app has none", () => {
    show("signed-out");
    expect(screen.getByText(/^Your games: who you played/)).toHaveTextContent(
      "On a social meetup, only who you played, at which board and when: no result.",
    );
    expect(screen.queryByText(/At a social meetup where the app finds games/)).not.toBeInTheDocument();
    expect(screen.getByText(/serves the website/)).not.toHaveTextContent("social meetup");
  });

  // The meetup rooms' Worker holds the line, and only while the meetup is on.
  it("says what the room holds while a social meetup finds games, who sees it, and that it is forgotten", () => {
    vi.stubEnv("VITE_ROOM_URL", "https://rooms.rookwood.example.com");
    show("signed-out");
    const kept = screen.getByText(/^At a social meetup where the app finds games, only while the meetup is on/);
    expect(kept).toHaveTextContent("that you are looking for a game, since when, and the board you wait at.");
    expect(kept).toHaveTextContent("How many times you said a board was in use or that nobody came.");
    expect(kept).toHaveTextContent("And for half a minute, each tap that changed who plays or waits where, so it can be taken back.");
    expect(kept).toHaveTextContent("None of this is put in the database. It is forgotten when the meetup closes, or 12 hours after the last tap if nobody closes it.");
    const seen = screen.getByText(/^At a social meetup where the app finds games, who is looking/);
    expect(seen).toHaveTextContent("is seen, while the meetup is on, by players who have been to a meetup, as who checked in is.");
    expect(seen).toHaveTextContent("So is which boards are marked in use, but not who marked them.");
    expect(seen).toHaveTextContent("The big screen in the room shows who is waiting, by name. Nobody can read the taps in the app.");
    expect(screen.getByText(/serves the website/)).toHaveTextContent(
      "At a social meetup where the app finds games, it also holds who is looking for one, until the meetup closes.",
    );
    expect(screen.queryByText(/^Your waits and your taps/)).not.toBeInTheDocument();
  });

  it("says nothing of the rooms in the demo, whose line never leaves the tab", () => {
    vi.stubEnv("VITE_DEMO", "true");
    vi.stubEnv("VITE_ROOM_URL", "https://rooms.rookwood.example.com");
    show("signed-out");
    expect(screen.queryByText(/At a social meetup where the app finds games/)).not.toBeInTheDocument();
  });

  it("gives how long the services keep their own logs", () => {
    show("signed-out");
    const line = screen.getByText(/The services that run the app keep their own short-lived logs/);
    expect(line).toHaveTextContent("can show your email for a day after you last signed in");
    expect(line).toHaveTextContent("a record of each email it sent you for 30 days");
    expect(screen.getByText(/^Last changed/)).toHaveTextContent(`Last changed ${DEFAULT_WORDING.privacy.changed}.`);
  });

  // Who reads members' data.
  it("says a new account sees numbers and no names, a suspended player nothing, and that the first check-in is kept", () => {
    show("signed-out");
    expect(screen.getByText(/^Players who have checked in to a meetup can see your name/)).toHaveTextContent(
      "A new account that hasn't been to a meetup yet sees how many are coming, as a number, and no names. A suspended player sees none of it.",
    );
    expect(screen.getByText(/^The meetups you said you.d come to, and the ones you checked in at\./)).toHaveTextContent(
      "And when you first checked in to one: from then on you see other players.",
    );
  });

  it("says who sees when you came, and that the came-back board keeps nothing of its own", () => {
    show("signed-out");
    expect(screen.getByText(/Players who have checked in to a meetup can see your name/)).toHaveTextContent("who is coming to each meetup and who checked in.");
    const line = screen.getByText(/Organizers and admins see which meetup was your first with us/);
    expect(line).toHaveTextContent("whether you came again within four weeks");
    // The database stores nothing, and refuses a player.
    expect(line).toHaveTextContent("It is worked out from your check-ins and games each time they look. Nothing more is kept for it, and it isn't shown to players.");
    expect(screen.getByText("The meetups you came to, so the club's count of who was new and who came back does not change.")).toBeInTheDocument();
  });

  it("says how they heard is kept, who sees it, and that it goes when they leave", () => {
    show("signed-out");
    expect(screen.getByText(/How you heard about the club, if you told us when you joined/)).toHaveTextContent("We ask once, and you can skip it.");
    // The table's policies: the player and staff read it; nobody updates or deletes it through the API.
    expect(screen.getByText(/How you heard about the club is seen by you and by organizers and admins/)).toHaveTextContent(
      "Other players can't see it, and nobody can change it from the app.",
    );
    // It references the profile, which remove_player() deletes.
    expect(screen.getByText(/^The rating you gave us, how you heard about the club/)).toBeInTheDocument();
  });

  it("says exactly what hiding a rating does and does not do", () => {
    show("signed-out");
    expect(screen.getByText("Whether you chose to hide your rating from other players.")).toBeInTheDocument();
    expect(screen.getByText(/^Players who have checked in to a meetup can see your name/)).toHaveTextContent(
      "They can see your club rating and the rating you gave us too, unless you hide them.",
    );
    const hiding = screen.getByText(/^You can hide your rating on your profile/);
    // The policies on ratings, rating_history and outside_rating(): not through the API either.
    expect(hiding).toHaveTextContent("not by asking the club's database directly");
    expect(hiding).toHaveTextContent("You still see yours on your profile.");
    expect(hiding).toHaveTextContent("Organizers still see it, marked as hidden, when they check people in");
    expect(hiding).toHaveTextContent("the app still pairs you by it, exactly as before");
    expect(hiding).toHaveTextContent("Only you can turn it on or off.");
    // The honest edge: an opponent's own numbers say something about yours.
    const not = screen.getByText(/^What hiding doesn.t hide/);
    expect(not).toHaveTextContent("your games, your results, and your place and points");
    expect(not).toHaveTextContent("could make a rough guess at yours");
    expect(screen.getByText("If you hid your rating, it stays hidden.")).toBeInTheDocument();
  });

  // profiles.terms_version and terms_agreed_at, which only the player reads (my_terms_agreement()).
  it("says the club keeps which version of the rules and terms a player agreed to, and when, and not their age", () => {
    show("signed-out");
    expect(screen.getByText(/^Which version of how we play and the terms of use you agreed to, and when, so the app asks/)).toHaveTextContent(
      `Ticking the box also says you're ${AGE} or older; we don't keep your age.`,
    );
  });

  it("says other players can't see the agreement, and where staff can", () => {
    show("signed-out");
    const line = screen.getByText(/^Which version of how we play and the terms of use you agreed to, and when, is yours/);
    expect(line).toHaveTextContent("other players can't see it.");
    // An organizer's correction to a profile is audited whole, agreement included (audit_row_change()).
    expect(line).toHaveTextContent("If an organizer changes your profile, the record of that change shows it too.");
  });

  it("says a signed-out visitor can read how we play and the terms of use as well, and links to both", () => {
    show("signed-out");
    expect(
      screen.getByText(
        /^You have to sign in to see anything about a player\. Someone who isn.t signed in can read the homepage, how a meetup works, who we are, this page, how we play, the terms of use, the questions people ask, the sign-in screen and the page that turns calendar emails off, and nothing else\. The one exception is your calendar.s address, below\./,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "How we play" })).toHaveAttribute("href", "/rules");
    expect(screen.getByRole("link", { name: "Terms of use" })).toHaveAttribute("href", "/terms");
    expect(screen.queryByRole("link", { name: "What we keep about you" })).toBeNull();
  });

  it("says what the homepage shows anyone: the next nights and how many are coming, never who", () => {
    show("signed-out");
    expect(
      screen.getByText(
        "The homepage lists the next meetups for anyone: the name, day, time and place, the format, and how many are coming and how many spaces the meetup has, as numbers. Never who is coming.",
      ),
    ).toBeInTheDocument();
  });

  it("sends people to an organizer while the club has no address", () => {
    show("signed-out");
    expect(screen.getByText(/Or ask an organizer at a club meetup, and one of the club's admins deletes it for you/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /@/ })).toBeNull();
  });

  it("gives the address once there is one", () => {
    show("signed-out", "hello@example.com");
    const links = screen.getAllByRole("link", { name: "hello@example.com" });
    expect(links).toHaveLength(3);
    expect(links[0]).toHaveAttribute("href", "mailto:hello@example.com");
  });

  it("writes to the club's own address by default", () => {
    const auth: AuthValue = { state: { status: "signed-out" }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() };
    render(
      <AuthContext.Provider value={auth}>
        <MemoryRouter>
          <Privacy />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(screen.getAllByRole("link", { name: "hello@rookwood.example.com" })[0]).toHaveAttribute(
      "href",
      "mailto:hello@rookwood.example.com",
    );
  });

  it("names each service that handles the data, with its privacy policy", () => {
    show("signed-out");
    for (const [name, href] of [
      ["Supabase", "https://supabase.com/privacy"],
      ["Resend", "https://resend.com/legal/privacy-policy"],
      ["Cloudflare", "https://www.cloudflare.com/privacypolicy/"],
      ["GitHub", "https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement"],
      ["Google", "https://policies.google.com/privacy"],
    ] as const) {
      expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
    }
    expect(screen.getByText(/No tracking, analytics or advertising cookies/)).toBeInTheDocument();
  });

  // Which service a club's address is with, and where its database keeps the data, only the club knows.
  it("names the club's mailbox and where the data is stored once the club says, and neither before", () => {
    show("signed-out");
    const services = () => [...screen.getByRole("region", { name: "Services that handle it for us" }).querySelectorAll("li")].map((item) => item.textContent);
    expect(services()).toHaveLength(5);
    expect(services()[0]).toBe("Supabase holds the database and runs sign-in.");
    expect(document.body).not.toHaveTextContent("receives what you write to the club's email address.");
    cleanup();

    setWording({
      ...DEFAULT_WORDING,
      privacy: { ...DEFAULT_WORDING.privacy, storedIn: "Ireland", mailbox: { name: "Fastmail", policy: "https://www.fastmail.com/policies/privacy/" } },
    });
    show("signed-out");
    expect(services()[0]).toBe("Supabase holds the database and runs sign-in. The data is stored in Ireland.");
    // Third, after the two the app itself sends through.
    expect(services()[2]).toBe("Fastmail receives what you write to the club's email address.");
    expect(screen.getByRole("link", { name: "Fastmail" })).toHaveAttribute("href", "https://www.fastmail.com/policies/privacy/");
  });

  it("says who runs the club in the club's name, and who \"we\" is", () => {
    show("signed-out");
    expect(screen.getByRole("region", { name: "Who we are" })).toHaveTextContent(
      "Rookwood Chess Club runs this app for its chess meetups. When this page says \u201cwe\u201d, it means the people who run the club.",
    );
  });

  // Named only while the build has them on.
  it("names the bot check and page views only in a build that has them", () => {
    show("signed-out");
    expect(screen.queryByRole("link", { name: "GoatCounter" })).toBeNull();
    expect(screen.queryByText(/checks that a person and not a script is asking/)).toBeNull();
    expect(screen.queryByText(/Page views are counted without one/)).toBeNull();
    cleanup();

    vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "0x4AAA");
    vi.stubEnv("VITE_GOATCOUNTER_URL", "https://example.goatcounter.com/count");
    show("signed-out");
    expect(screen.getByRole("link", { name: "GoatCounter" })).toHaveAttribute("href", "https://www.goatcounter.com/help/privacy");
    expect(screen.getByRole("link", { name: "GoatCounter" }).closest("li")).toHaveTextContent(
      "counts which screens are opened, with every id taken out of the address, and the site a visitor came from. It sets no cookie and is sent nothing about who you are.",
    );
    expect(screen.getByRole("link", { name: "Cloudflare" }).closest("li")).toHaveTextContent(
      "When you ask for a sign-in email, it also checks that a person and not a script is asking.",
    );
    expect(screen.getByText(/No tracking, analytics or advertising cookies/)).toHaveTextContent("Page views are counted without one: see the services above.");
    vi.unstubAllEnvs();
    cleanup();

    // The demo never counts, whatever the build names.
    vi.stubEnv("VITE_DEMO", "true");
    vi.stubEnv("VITE_GOATCOUNTER_URL", "https://example.goatcounter.com/count");
    show("signed-out");
    expect(screen.queryByRole("link", { name: "GoatCounter" })).toBeNull();
    vi.unstubAllEnvs();
  });

  it("uses the club's one address, the same as how we play and the suspended screen", () => {
    expect(CONTACT_EMAIL).toBe("hello@rookwood.example.com");
    // Handed no address of its own, the page shows the club's.
    render(
      <AuthContext.Provider value={{ state: { status: "signed-out" }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() }}>
        <MemoryRouter>
          <Privacy />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    for (const link of screen.getAllByRole("link", { name: CONTACT_EMAIL })) {
      expect(link).toHaveAttribute("href", `mailto:${CONTACT_EMAIL}`);
    }
    expect(screen.getAllByRole("link", { name: CONTACT_EMAIL }).length).toBeGreaterThan(0);
  });

  // event_signups.place, created_at and moved_in_at, read by every signed-in member.
  it("says what a waitlist keeps, who sees it, and that an organizer's exceptions are written down", () => {
    show("signed-out");
    expect(screen.getByText(/^If a meetup is full when you say you.re coming/)).toHaveTextContent(
      "your place on its waitlist, and when you got a space.",
    );
    expect(screen.getByText(/^Who is on a meetup.s waitlist, and in what order/)).toHaveTextContent(
      "is seen by players who have been to a meetup, as who is coming is.",
    );
    // move_up() and a check-in over the limit each write an audit row.
    expect(screen.getByText(/^On a full meetup, an organizer can move you up from the waitlist/)).toHaveTextContent(
      "or let you in over the limit. Each time, that is written down too.",
    );
  });

  it("says the age is ticked, not kept, and that hiding a rating is a choice", () => {
    show("signed-out");
    expect(screen.getByRole("region", { name: "Age" })).toHaveTextContent(
      `The club is for people ${AGE} and over. When you join, you tick a box to say you are. We don't knowingly keep anything about anyone younger, and delete it if we find out.`,
    );
    expect(screen.getByText(/^Hide it:/)).toHaveTextContent("hide your rating from other players on your profile");
  });

  it("keeps the anchor a suspended player is sent to", () => {
    show("signed-out");
    expect(screen.getByRole("heading", { level: 2, name: "How long, and how to leave" })).toHaveAttribute("id", "privacy-leave");
  });

  it("offers a signed-out visitor the way to sign in", () => {
    show("signed-out");
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
  });

  it("does not offer it to a signed-in player", () => {
    show("signed-in");
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  });

  it("has no em dashes and no exclamation marks", () => {
    const { container } = show("signed-out", "hello@example.com");
    expect(container.textContent).not.toMatch(/[—!]/);
  });
});
