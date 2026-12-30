// The long wording: the words about a club rather than about the app, which a club writes for
// itself. Each piece below is one file. The core has a neutral one in src/club-defaults/wording, and a
// club that wants its own words puts a file of the same name and shape in club/wording at the top of
// the repository. The build takes the club's file when it is there and the default when it is not,
// piece by piece, and a piece of the wrong shape fails typecheck where wording/club.ts reads it.
// A piece names its type as "@wording", which is this file, so a default copied into club/wording
// needs nothing changed but its words.
//
// A piece is plain data, with no React in it, so a club writes words and nothing else. A text may
// hold a few marks, which Words.tsx turns into what they stand for:
//
//   [how we play](/rules)   a link to a page of the app, or to an address that starts with https://
//   {club}                  the club's name, from its settings
//   {email}                 the club's address, as a link to write to it
//   {email-breaks}          the same, allowed to wrap after the @ where a long paragraph meets a small phone
//   {age}                   the youngest age the club takes, the terms' minimumAge
//   {starting-rating}       the rating a player with none starts at
//
// Copy follows design/design-system/README.md: plain words, no emojis, no em dashes.

/** A sentence or a paragraph, with the marks above. */
export type Text = string;

/** Lines under one another, with a sentence leading into them if there is one. */
export interface List {
  lead?: Text;
  items: readonly Text[];
  /** Steps in an order, numbered. Left out, the lines are bullets. */
  numbered?: true;
}

export type Says = Text | List;

/** One line of the rules. */
export interface Line {
  /**
   * The anchor of the line on its page. It says what the line is about and stays the same when the
   * words change, since a ban names the rule that was broken by it: /rules#no-outside-help. Never
   * reuse one for another rule.
   */
  id: string;
  says: Says;
  /** A line that says how a game goes rather than a rule someone can break: a ban never names it. */
  explains?: true;
}

/** A heading of the rules, with the rules under it. */
export interface RuleGroup {
  id: string;
  heading: string;
  rules: readonly Line[];
}

/** A term: its plain first sentence in bold, then the firm version. */
export interface Term {
  id: string;
  title: string;
  says: Text;
}

/** The homepage's lines under the club's name, and the club's line on the sign-in screen. */
export interface LandingWording {
  /** The club's promise, set large under its name and again at the foot of Who we are. */
  promise?: Text;
  /** What the club is, in a line. */
  tagline: Text;
  /** The club in one line on the sign-in screen, for someone at the door deciding whether to sign up. */
  signIn?: Text;
}

/** Who we are: the homepage's row that opens, and the page of the same name. */
export interface AboutWording {
  /** Beside "Who we are" on the homepage's row. */
  detail: string;
  /** The story, a paragraph each. */
  story: readonly Text[];
}

/** How we play: the rules of engagement, which every player agrees to with the terms. */
export interface RulesWording {
  /** The rules, under their headings. */
  groups: readonly RuleGroup[];
  /** After the rules: who to tell. */
  ifSomethingIsWrong: RuleGroup;
  /** And what happens when a rule is broken. */
  whatHappens: RuleGroup;
  /**
   * Near the end of the page: how to help at meetups or host one. Not a rule, and nothing a player
   * agrees to. The profile and the sign-in screen link here.
   */
  helpOrHost: { heading: string; says: readonly Text[] };
}

/** The terms of use. */
export interface TermsWording {
  /** The day the words of the rules or the terms last changed, as the two pages print it. */
  changed: string;
  /**
   * The youngest age the club takes. The tick box that agrees to the rules and terms says the player
   * is this old or older, and {age} is this number anywhere in the wording. The app keeps nobody's age.
   */
  minimumAge: number;
  /** What the page opens with, before anything else. */
  opening: Term;
  /** A promise the club makes in bold under the opening, what it means line by line, and what follows. */
  pledge?: { lead: Text; means: readonly Text[]; then: readonly Text[] };
  terms: readonly Term[];
}

/**
 * The club's own lines of "What we keep about you". The rest of that page is the core's, since each
 * line of it has to stay true of the database.
 */
export interface PrivacyWording {
  /** The day the club's lines, or the page's own, last changed. */
  changed: string;
  /** Under "Who we are": who runs the club, and who "we" is. */
  who: Text;
  /** Under "Age". */
  age: Text;
  /** Where the club's database project keeps its data, as in "stored in the United States". */
  storedIn?: string;
  /** The service the club's email address is with, which receives what people write to it. */
  mailbox?: { name: string; policy: string };
}

/**
 * What deleting an account takes away and what it leaves: the lines under "How long, and how to
 * leave" on the privacy page, and the same lines in the question behind "Delete my account" on the
 * profile. What happens is the database's, the same for every club; these are the words for it.
 */
export interface LeavingWording {
  /** What goes with the account, a line each. */
  goes: readonly Text[];
  /** What stays, and why, a line each. */
  stays: readonly Text[];
  /** In place of the button for an organizer or an admin, who is made a player first: who to ask. */
  staff: Text;
  /** In place of the button while the player is suspended: how to leave all the same. */
  suspended: Text;
}

export interface Question {
  asks: string;
  /** The answer, one paragraph. */
  says: Text;
}

export interface QuestionGroup {
  id: string;
  heading: string;
  questions: readonly Question[];
}

/** Questions people ask. */
export interface FaqWording {
  groups: readonly QuestionGroup[];
}

/** Every piece. */
export interface Wording {
  landing: LandingWording;
  about: AboutWording;
  rules: RulesWording;
  terms: TermsWording;
  privacy: PrivacyWording;
  leaving: LeavingWording;
  faq: FaqWording;
}
