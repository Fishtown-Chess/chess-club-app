// The initials in the circle at the end of the header, which opens the player's profile.
// One or two characters, the first of the player's first word and of their last, so the circle
// is the same size whatever the name, and an admin's four links and the circle fit on one row at
// 320px. They are only seen: a screen reader is given the whole name instead.

/** A name that is an email address: what the header has when the profile could not be read. */
const ADDRESS = /^[^\s@]+@[^\s@]+$/;

/** What can stand for a word: a letter, in any script, or a digit. Not an emoji or a bracket. */
const LETTER = /^[\p{L}\p{N}]/u;

/** Scripts whose letters join the next one, so two initials side by side would read as a word. */
const JOINS = /^[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Nko}\p{Script=Mongolian}\p{Script=Adlam}]/u;

/** The zero-width non-joiner, which keeps two such letters apart, as initials are written. */
const APART = String.fromCharCode(0x200c);

const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

/** What a reader sees as one character: a letter with its accent, a flag, an emoji with its skin tone. */
function characters(text: string): string[] {
  return segmenter ? Array.from(segmenter.segment(text), ({ segment }) => segment) : Array.from(text);
}

/** The first letter or digit in a word, as a capital where it has a capital of one character. */
function initial(word: string): string | undefined {
  const first = characters(word).find((character) => LETTER.test(character));
  if (first === undefined) return undefined;
  const capital = first.toUpperCase();
  // "ß" in capitals is "SS": two letters are not an initial.
  return characters(capital).length === 1 ? capital : first;
}

/**
 * "Marcus de la Bell" is "MB", "Ellie" is "E", "2Pac Shakur" is "2S". A word with no letter in it,
 * an emoji say, is passed over; a name with no letter at all is its own first character. An email
 * address is read from its part before the @, split where a name would have a space:
 * "marcus.bell@example.com" is "MB".
 */
export function initialsOf(name: string): string {
  const text = name.trim();
  const words = ADDRESS.test(text) ? text.slice(0, text.lastIndexOf("@")).split(/[._+-]+/) : text.split(/\s+/);
  const letters = words.map(initial).filter((letter) => letter !== undefined);
  const first = letters[0];
  if (first === undefined) return characters(text)[0] ?? "";
  const last = letters.length > 1 ? (letters.at(-1) ?? "") : "";
  return first + (JOINS.test(first) && JOINS.test(last) ? APART : "") + last;
}
