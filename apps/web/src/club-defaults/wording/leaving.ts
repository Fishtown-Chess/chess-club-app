import type { LeavingWording } from "@wording";

/**
 * What deleting an account takes away and what it leaves, as a starting point. "What we keep about
 * you" and the question behind "Delete my account" read the same lines, so they cannot drift apart.
 * A club changes the words, not what happens: the database decides that, the same for every club.
 */
export const leaving: LeavingWording = {
  goes: [
    "Your account, your email address and the name you chose.",
    "The rating you gave us, how you heard about the club, and your calendar codes, so your calendar's address stops working.",
    "The notes you wrote: why you disputed a result, what you added when you said an opponent didn't show, and any note you posted to the club as an organizer.",
    "The list of meetups you answered about, and of notes you closed, and any suspension or concern about you.",
  ],
  stays: [
    "The games you played, with your name taken off, so everyone else's results and ratings still add up. They read \u201cFormer player\u201d.",
    "The meetups you came to, so the club's count of who was new and who came back does not change.",
    "A dispute or a no-show claim you made, without its words, as the record of how the game was settled.",
    "What you said about a meetup. It never had your name on it, so we can't tell which answers were yours.",
    "If you hid your rating, it stays hidden.",
  ],
  staff: "Organizers and admins can't delete their own account here. Ask an admin to make you a player first.",
  suspended: "You can't delete your account here while it is suspended. To leave, write to the club and an admin will remove it for you.",
};
