// The terms of use, as a starting point and not legal advice: they say what the app does and leave
// out everything only a club can decide, such as whether it charges, who runs it and which law it
// answers to. A club reads them, makes them its own in club/wording/terms.ts, and has someone who
// knows the law where it meets read them too. A change that matters raises the terms version, which
// asks every player to agree again.
import type { TermsWording } from "@wording";

export const terms: TermsWording = {
  changed: "17 December 2026",
  // Adults: the app has no way for a parent to agree for a child, and keeps nobody's age.
  minimumAge: 18,

  opening: {
    id: "what-this-is",
    title: "What this is.",
    says: "{club} uses this app to organize its chess meetups: who's coming, check-in, pairings, results, standings and a club rating. These are the terms for using it and for coming to a meetup.",
  },

  terms: [
    {
      id: "who-we-are",
      title: "Who we are.",
      says: '"The club", "we" and "organizers" in these terms mean {club} and the people who run its meetups.',
    },
    {
      id: "what-the-app-is-for",
      title: "What the app is for.",
      says: "Only for organizing chess among a group of people who want to play: saying you're coming, check-in, pairings, results, standings and ratings, in a competitive or casual format. It is not a marketplace, a dating service, or a place to sell or advertise anything. Players settle their own games, and organizers step in only for disputes, as set out in [how we play](/rules).",
    },
    {
      id: "your-own-risk",
      title: "You come at your own risk.",
      says: "You take part voluntarily and are responsible for your own safety, health, belongings, travel, and what you eat and drink. To the fullest extent the law allows, you release the club and the people who run it from any claim for injury, illness, loss, theft or damage arising from a meetup, the venue, other players, or the app.",
    },
    {
      id: "venues",
      title: "Venues.",
      says: "Where a meetup is held somewhere the club doesn't own or run, the venue is responsible for its premises, staff, safety and rules. Follow them; the venue may refuse anyone.",
    },
    {
      id: "other-players",
      title: "Other players.",
      says: "Players are responsible for their own behaviour. The club isn't responsible for what other people say or do, but will act on reports under the [rules of engagement](/rules).",
    },
    {
      id: "age",
      title: "Age.",
      says: "You must be {age} or older to sign up.",
    },
    {
      id: "as-is",
      title: "The app is provided as is.",
      says: "It may have bugs, downtime or errors. Ratings, pairings, results and standings are for pairing and the club's tables only, may be corrected or recalculated, and carry no guarantee. We may change, pause or shut down the app at any time.",
    },
    {
      id: "no-liability",
      title: "No liability.",
      says: "To the fullest extent the law allows, the club and the people who run it are not liable for any direct, indirect or consequential loss, including lost data, arising from the club, its meetups or the app.",
    },
    {
      id: "your-own-actions",
      title: "You cover your own actions.",
      says: "If your behaviour at a meetup or in the app leads to a claim against the club or the people who run it, you agree to be responsible for it.",
    },
    {
      id: "accounts",
      title: "Accounts.",
      says: "One per person, with your own email. Keep your sign-in to yourself. An organizer may change an unclear display name. We may suspend, ban or remove an account at our discretion, with or without notice.",
    },
    {
      id: "photos",
      title: "Photos and what you post.",
      says: "Don't post or share photos of others without their OK. Anything you enter in the app (your name, results, notes) may be shown to other members, as described in [what we keep about you](/privacy).",
    },
    {
      id: "your-data",
      title: "Your data.",
      says: "See [what we keep about you](/privacy). The club never sells or shares your data.",
    },
    {
      id: "changes",
      title: "Changes.",
      says: "We may update these terms. If you keep using the app after a change, you accept it; for a significant change we'll ask you to agree again the next time you open the app.",
    },
    {
      id: "whole-agreement",
      title: "If part of this doesn't hold, and which law applies.",
      says: "If any part of these terms can't be enforced, the rest still applies. These terms are governed by the law of the place where the club meets.",
    },
  ],
};
