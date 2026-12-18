import type { FaqWording } from "@wording";

/**
 * The questions and their answers. Each answer repeats what the app already says somewhere else, so
 * when one of those changes, change the answer here with it: the bye, a result counting at once, the
 * next round starting by itself, leaving, asking to sit out, a casual night, and the rating help on
 * the profile. A club adds what only it can answer, such as what a meetup costs and what to bring.
 */
export const faq: FaqWording = {
  groups: [
    {
      id: "before",
      heading: "Before you come",
      questions: [
        {
          asks: "Do I need to be good at chess?",
          says: "No. Each round you play someone on about the same score as you, so after a round or two your games are close.",
        },
        {
          asks: 'What does "Count me in" do?',
          says: 'It says you\'re coming. On a meetup with a limit it keeps you a space, as long as you check in before check-in closes. If the meetup is full you join the waitlist, and you move up by yourself when a space opens. "Can\'t make it" gives your space to the first person waiting.',
        },
      ],
    },
    {
      id: "on-the-night",
      heading: "At the meetup",
      questions: [
        {
          asks: "What happens when I arrive?",
          says: "Check in on your phone once you're in the room. When round 1 is paired, your card shows your board number, your colour and who you're playing.",
        },
        {
          asks: "How many rounds are there, and how long is a game?",
          says: 'The meetup says, for example "5 rounds of Swiss, 10+5". The first number is the minutes each player has on the clock for the whole game. The second is the seconds added to your clock after each move, so 10+0 adds none. A casual meetup sets no time control.',
        },
        {
          asks: "How am I paired?",
          says: "Each round you play someone on about the same score, and not someone you've already played if it can be helped. In a small room everyone may play everyone once instead. Once every game of a round has a result, the next round starts by itself two minutes later.",
        },
        {
          asks: "What is a bye?",
          says: "With an odd number in the room, one person sits out each round. Your first free round of a meetup counts as a win. A second one at that meetup scores nothing.",
        },
        {
          asks: "I'm late. Can I still play?",
          says: "Yes. Check in when you get there. If a round was paired before you checked in, you're on a board in the next one.",
        },
        {
          asks: "I need to leave early, or miss a round.",
          says: 'To go home, tap "I\'m leaving": you won\'t be paired again, and your games count. Changed your mind? An organizer can check you back in. To miss one round, tap "I have to miss a round" before that round is paired. You sit it out for no points, and play the rounds after it.',
        },
      ],
    },
    {
      id: "your-game",
      heading: "Your game",
      questions: [
        {
          asks: "How do I report my result?",
          says: 'On your card, tap "I won", "Draw" or "I lost". It counts straight away. Either of you can report it.',
        },
        {
          asks: "The result is wrong, or my opponent and I disagree.",
          says: 'Tap "That\'s wrong" on your card and say what it was. Either of you can, until the meetup closes. The result counts as it is until an organizer looks. How to settle a game at the board is in [How we play](/rules).',
        },
        {
          asks: "My opponent didn't show up.",
          says: 'Tap "My opponent isn\'t here". An organizer checks, and if they didn\'t come, the round is your bye, and a point.',
        },
      ],
    },
    {
      id: "ratings",
      heading: "Ratings and the season",
      questions: [
        {
          asks: "What is my club rating?",
          says: "It's the one we pair by. It starts from the outside rating on your profile: your rapid rating from Chess.com or Lichess, or your USCF rating. No rating? You start at {starting-rating}. Your first few meetups find your level, so it moves a lot at first.",
        },
        {
          asks: "Can I hide my rating?",
          says: 'Yes. "Hide my rating from other players" on your profile takes it off every screen other players see. You still see it, organizers still see it, and it still decides who you play.',
        },
        {
          asks: "What are season points?",
          says: "Each game earns season points, more for a win than a draw and more for a draw than a loss. The Season page says how many, under How this table works.",
        },
      ],
    },
    {
      id: "everything-else",
      heading: "Everything else",
      questions: [
        {
          asks: "Who do I ask?",
          says: "An organizer at the meetup. Any other time, email {email}.",
        },
      ],
    },
  ],
};
