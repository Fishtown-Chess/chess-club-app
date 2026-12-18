import { initialsOf } from "./initials";

// Written out, so that no invisible character sits in this file: the zero-width non-joiner, and
// a woman technologist with medium skin tone, which has a zero-width joiner inside it.
const APART = String.fromCharCode(0x200c);
const CODER = String.fromCodePoint(0x1f469, 0x1f3fd, 0x200d, 0x1f4bb);

describe("the initials in the header's circle", () => {
  it.each([
    ["Marcus Bell", "MB"],
    ["Marcus  de la Bell", "MB"],
    ["ellie park", "EP"],
    ["  Priya Raman  ", "PR"],
    ["Jean-Luc Picard", "JP"],
    ["(Eli) Norton", "EN"],
  ])("are the first letters of the first and last words: %j is %j", (name, initials) => {
    expect(initialsOf(name)).toBe(initials);
  });

  it.each([
    ["Ellie", "E"],
    ["Prince", "P"],
    ["王小明", "王"],
  ])("are one letter for a name of one word: %j is %j", (name, initials) => {
    expect(initialsOf(name)).toBe(initials);
  });

  it.each([
    ["2Pac Shakur", "2S"],
    ["007", "0"],
    ["3rd Rook", "3R"],
  ])("start with the digit a name starts with: %j is %j", (name, initials) => {
    expect(initialsOf(name)).toBe(initials);
  });

  it.each([
    ["😀 Sam Lee", "SL"],
    ["Sam 🦄", "S"],
    [`${CODER} Ada`, "A"],
    ["♞ Knight Rider", "KR"],
  ])("pass over a word with no letter in it, such as an emoji: %j is %j", (name, initials) => {
    expect(initialsOf(name)).toBe(initials);
  });

  it.each([
    ["🦄🦄", "🦄"],
    [CODER, CODER],
    ["🇮🇪 🇮🇹", "🇮🇪"],
  ])("are the first character of a name with no letter at all, whole: %j is %j", (name, initials) => {
    expect(initialsOf(name)).toBe(initials);
  });

  it("read a name written right to left in its own order, the first name's letter first", () => {
    expect(initialsOf("דוד לוי")).toBe("דל");
    expect(initialsOf("רות")).toBe("ר");
  });

  // Written side by side, two Arabic letters join up and read as a word, "مع". Initials are written apart.
  it("keep two Arabic letters apart, and leave one alone", () => {
    expect(initialsOf("محمد علي")).toBe(`م${APART}ع`);
    expect(initialsOf("علي")).toBe("ع");
    expect(initialsOf("Sam علي")).toBe("Sع");
  });

  it("keep a letter's accent, however it is written", () => {
    expect(initialsOf("émile zola")).toBe("ÉZ");
    expect(initialsOf("émile zola".normalize("NFD"))).toBe("ÉZ".normalize("NFD"));
    expect(initialsOf("Ñandú Pérez")).toBe("ÑP");
  });

  it("keep a letter whose capital would be two letters as it is", () => {
    expect(initialsOf("ßen Ober")).toBe("ßO");
  });

  it.each([
    ["sam@example.com", "S"],
    ["marcus.bell@example.com", "MB"],
    ["new_player+club@example.com", "NC"],
    ["1987.fan@example.com", "1F"],
    ["j@x.co", "J"],
  ])("read an email address from its part before the @: %j is %j", (address, initials) => {
    expect(initialsOf(address)).toBe(initials);
  });

  it("are a name's own words when it only has an @ in it", () => {
    expect(initialsOf("Eli @ the club")).toBe("EC");
  });

  it("are nothing for nothing", () => {
    expect(initialsOf("")).toBe("");
    expect(initialsOf("   ")).toBe("");
  });

  it("are never more than two characters", () => {
    for (const name of ["Marcus Aurelius Antoninus Bell", "a b c d e f", "Bartholomew Alexander Fitzgerald-Montgomery van der Westhuize"]) {
      expect(Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(initialsOf(name)))).toHaveLength(2);
    }
  });
});
