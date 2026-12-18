// @vitest-environment node
// The profile form and the database decide in two places what counts as a character someone can see:
// visibleLength() in src/profile/profile.ts, and has_visible_text() in the database. If they
// disagreed, a name the form let through would come back from the database as a failed save. So
// this reads the database's list out of the migrations, from the newest one that writes the
// function, and checks, for every code point there is, that the form calls it invisible exactly
// when the database does.
import { readdirSync, readFileSync } from "node:fs";
import { visibleLength } from "../src/profile/profile";

const folder = new URL("../../../supabase/migrations/", import.meta.url);
/** Every migration's text, oldest first, whether the folder holds a history of them or one that makes the whole database. */
const migrations = readdirSync(folder)
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .map((name) => readFileSync(new URL(name, folder), "utf8"))
  .join("\n");

/** The database's list: the quoted pieces between `p_text ~ ('[^'` and `']')`, joined up. */
function databaseList(): string {
  const body = [...migrations.matchAll(/select p_text ~ \('\[\^'([\s\S]*?)\|\| '\]'\);/g)].at(-1)?.[1];
  if (!body) throw new Error("has_visible_text() is not where this test looks for it");
  const pieces = [...body.matchAll(/'([^']*)'/g)].map((match) => match[1]!);
  // Postgres writes a code point past FFFF as \U and eight digits; JavaScript as \u{...}.
  return pieces.join("").replace(/\\U([0-9A-Fa-f]{8})/g, "\\u{$1}");
}

describe("what counts as a character someone can see", () => {
  it("is the same in the profile form as in the database, for every code point", () => {
    const invisible = new RegExp(`[${databaseList()}]`, "u");
    const disagree: string[] = [];
    // From 1: a database text never holds the code point 0. Surrogates are not characters.
    for (let code = 1; code <= 0x10ffff; code++) {
      if (code >= 0xd800 && code <= 0xdfff) continue;
      const char = String.fromCodePoint(code);
      if (invisible.test(char) !== (visibleLength(char) === 0)) disagree.push(code.toString(16));
    }
    expect(disagree).toEqual([]);
  });

  it("finds the database's list, with its ranges", () => {
    const list = databaseList();
    expect(list).toContain("\\u2000-\\u200F");
    expect(list).toContain("\\u{000E0100}-\\u{000E01EF}");
  });
});
