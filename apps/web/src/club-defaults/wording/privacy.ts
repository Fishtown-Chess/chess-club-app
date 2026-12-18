import type { PrivacyWording } from "@wording";

/**
 * The club's own lines of "What we keep about you", as a starting point. A club says who it is, and
 * names where its database keeps the data and the service its email address is with: the page lists
 * neither until it does.
 */
export const privacy: PrivacyWording = {
  changed: "17 December 2026",
  who: "{club} runs this app for its chess meetups. When this page says \u201cwe\u201d, it means the people who run the club.",
  age: "The club is for people {age} and over. When you join, you tick a box to say you are. We don't knowingly keep anything about anyone younger, and delete it if we find out.",
};
