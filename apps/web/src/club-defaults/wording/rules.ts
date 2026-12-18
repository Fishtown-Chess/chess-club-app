// The rules of engagement, as a starting point: what players agree to with the terms. A club reads
// them, changes what it runs differently, and puts its own in club/wording/rules.ts. A change that
// matters raises the terms version, which asks every player to agree again.
import type { RulesWording } from "@wording";

export const rules: RulesWording = {
  // Players settle their own games, and the standard rules below are the fallback. A dispute goes to
  // whoever is running the meetup.
  groups: [
    {
      id: "settling-your-own-game",
      heading: "Settling your own game",
      rules: [
        {
          id: "settle-it-yourselves",
          explains: true,
          says: "Most games here settle themselves. You and your opponent decide how you want to play, and you can ask each other anything. Nobody minds. Be kind to newer players.",
        },
        {
          id: "agree-before-you-start",
          explains: true,
          says: "Before you start, agree on how you'll play. Pick touch-move (if you touch a piece, you have to move it) or take-backs (you can undo a move). Whatever you agree on is the rule for that game only.",
        },
        { id: "standard-rules", explains: true, says: "If you don't agree on anything, use these standard rules." },
      ],
    },
    {
      id: "touching-pieces",
      heading: "Touch-move",
      rules: [
        {
          id: "touch-move",
          says: 'If you touch one of your pieces on purpose, you have to move it. If you only want to straighten a piece, say "adjust" first.',
        },
      ],
    },
    {
      id: "illegal-moves",
      heading: "Illegal moves",
      rules: [
        {
          id: "illegal-move",
          explains: true,
          says: "An illegal move is a move the piece isn't allowed to make. If someone makes one, they take it back and play a legal move instead. Nobody loses time.",
        },
      ],
    },
    {
      id: "draws",
      heading: "Draws",
      rules: [
        {
          id: "when-its-a-draw",
          explains: true,
          says: {
            lead: "A draw means nobody wins. A game is a draw when:",
            items: [
              "Both players agree. You can offer one on your turn.",
              "Stalemate: the player to move has no legal move but isn't in check.",
              "The same position happens three times.",
              "Neither side has enough pieces left to checkmate.",
              "A player runs out of time, but their opponent couldn't checkmate them anyway.",
            ],
          },
        },
      ],
    },
    {
      id: "still-cant-agree",
      heading: "Still can't agree?",
      rules: [
        {
          id: "disputes",
          explains: true,
          says: {
            numbered: true,
            items: ["Stop the clock.", "Ask whoever's running the meetup to help.", "They decide, and their decision stands for that meetup."],
          },
        },
      ],
    },
    {
      id: "fair-play",
      heading: "Fair play",
      rules: [
        { id: "no-coaching", says: "No coaching someone else's game while it's on." },
        { id: "no-outside-help", says: "No engines, apps or outside help during a game. That's cheating." },
      ],
    },
    {
      id: "with-each-other",
      heading: "With each other",
      rules: [
        { id: "no-harassment", says: "No harassment, no unwanted comments or attention, no slurs or threats." },
        { id: "respect-no", says: 'Respect "no" the first time.' },
        { id: "everyone-welcome", says: "The club welcomes every level, every background and every gender." },
      ],
    },
    {
      id: "photos",
      heading: "Photos",
      rules: [{ id: "photos-ok", says: "No photos or video of someone without their OK." }],
    },
    {
      id: "the-venue",
      heading: "The venue",
      rules: [
        { id: "venue-rules", says: "Follow the venue's rules." },
        { id: "venue-staff", says: "Be kind to its staff." },
        { id: "the-boards", says: "Leave the boards as you found them." },
      ],
    },
  ],

  ifSomethingIsWrong: {
    id: "if-something-is-wrong",
    heading: "If something's wrong",
    rules: [
      {
        id: "tell-us",
        says: "Tell an organizer at the meetup, or email {email}. Reports are taken seriously and kept private.",
      },
    ],
  },

  // What the app can do about it: an admin suspends a player until a date, or until it is lifted.
  whatHappens: {
    id: "what-happens",
    heading: "What happens if a rule is broken",
    rules: [
      { id: "a-quiet-word", says: "A quiet word first." },
      { id: "suspension-or-ban", says: "Then a suspension or a ban decided by an admin, for serious or repeated problems." },
      { id: "immediate-ban", says: "Cheating or threats can mean an immediate ban." },
    ],
  },

  helpOrHost: {
    heading: "Want to help, or host a meetup?",
    says: [
      "If you'd like to help at meetups, or host one, write to the organizers at {email-breaks}. Tell us a little about yourself and the place you have in mind.",
    ],
  },
};
