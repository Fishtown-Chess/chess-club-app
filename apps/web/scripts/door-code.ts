// The door code: one QR code a club prints once, for the door, that opens the app's front door
// (the address in its theme). Drawn here, ahead of time, into SVG files that are committed:
//
//   apps/web/public/door-code.svg         the core's, for the plain theme's address
//
// and, when the checkout has a club's theme (scripts/theme.ts):
//
//   club/theme/public/door-code.svg       the club's code, which the organizer's door sheet shows
//   club/theme/door-kit/door-code.svg     the same file, beside the club's other materials
//   club/theme/door-kit/door-sheet.svg    a letter-size sheet with the club's mark, for the door
//
// Nothing that draws a QR code ships in the app: the address never changes, so neither does the
// picture, and a player's phone downloads none of this. door-code.test.ts checks the committed
// files are what this makes, and decodes them.
//
// Run `pnpm --filter @fscc/web door-code` after changing anything here, the address or the colours.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { encode } from "uqr";
import { SHEET_WORDS, shown } from "../src/door/door.ts";
import type { Theme } from "../src/theme/types.ts";
import { clubThemeFolder, coreTokens, defaultTheme, readTheme, themeColor, themedTokens } from "./theme.ts";

/** The Paper look of a theme, which is the one for print: its ink for the code and the words, its paper under them. */
function paperLook(theme: Theme) {
  const tokens = themedTokens(coreTokens(), theme);
  return {
    ink: themeColor(tokens, "text", "light"),
    paper: themeColor(tokens, "ground", "light"),
    muted: themeColor(tokens, "text-muted", "light"),
  };
}

/** The light border every scanner needs around a code, in modules. The standard asks for four. */
export const QUIET_ZONE = 4;

/**
 * The code's modules, true for dark, without the border. Error correction "Q" lets a quarter of
 * the code be lost (a scuff, a fold, tape across a corner) and still read, which suits paper on a
 * door. The library is pinned, and the test compares the files, so the picture never changes unseen.
 */
export function doorCodeModules(address: string): boolean[][] {
  return encode(address, { ecc: "Q", border: 0 }).data;
}

/** One square per dark module, set in from the border, as one path in units of a module. */
function modulesPath(modules: readonly (readonly boolean[])[]): string {
  const squares: string[] = [];
  modules.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) squares.push(`M${x + QUIET_ZONE} ${y + QUIET_ZONE}h1v1h-1z`);
    }),
  );
  return squares.join("");
}

/** The code alone: ink on paper, with its border, at 8 pixels a module. */
export function doorCodeSvg(theme: Theme): string {
  const modules = doorCodeModules(theme.address);
  const look = paperLook(theme);
  const size = modules.length + 2 * QUIET_ZONE;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size * 8}" height="${size * 8}" shape-rendering="crispEdges" role="img" aria-labelledby="door-code-title">`,
    `<title id="door-code-title">QR code for ${shown(theme.address)}</title>`,
    `<rect width="${size}" height="${size}" fill="${look.paper}"/>`,
    `<path fill="${look.ink}" d="${modulesPath(modules)}"/>`,
    `</svg>`,
    ``,
  ].join("\n");
}

/**
 * A mark as the sheet draws it: what is inside the file's <svg>, and the size it was drawn at.
 * The mark is the theme's favicon.svg, which the organizer's door page shows too.
 */
function markFrom(svg: string): { inside: string; width: number; height: number } {
  const found = /<svg[^>]*viewBox="0 0 ([\d.]+) ([\d.]+)"[^>]*>([\s\S]*)<\/svg>/.exec(svg);
  if (!found) throw new Error("The mark has to be an SVG with a viewBox that starts at 0 0");
  return { inside: found[3]!.trim(), width: Number(found[1]), height: Number(found[2]) };
}

/** Words broken into lines of at most `width` characters, at spaces. SVG text does not wrap itself. */
function lines(words: string, width: number): string[] {
  const out: string[] = [];
  for (const word of words.split(" ")) {
    const last = out.at(-1);
    if (last !== undefined && last.length + 1 + word.length <= width) out[out.length - 1] = `${last} ${word}`;
    else out.push(word);
  }
  return out;
}

const SERIF = `'Instrument Serif', Georgia, 'Times New Roman', serif`;
const SANS = `Inter, system-ui, -apple-system, 'Segoe UI', sans-serif`;
const MONO = `'IBM Plex Mono', ui-monospace, Menlo, monospace`;

/**
 * A US letter sheet (612 by 792 points) for the door: the mark, the club's name, a line to say
 * what the code does, the code, the address to type, and the sign-off, left aligned in the Paper
 * look. The lettering is set in the app's fonts where the printing machine has them; the
 * organizer's door page prints the same sheet with the fonts built in.
 */
export function doorSheetSvg(theme: Theme, markSvg: string): string {
  const modules = doorCodeModules(theme.address);
  const look = paperLook(theme);
  const mark = markFrom(markSvg);
  const size = modules.length + 2 * QUIET_ZONE;
  const codeWidth = 320;
  const left = 64;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 612 792" width="612" height="792" role="img" aria-labelledby="door-sheet-title">`,
    `<title id="door-sheet-title">${SHEET_WORDS.heading} QR code for ${shown(theme.address)}</title>`,
    `<rect width="612" height="792" fill="${look.paper}"/>`,
    // 84 points high, as the door page shows it, and set a little left so its body lines up with the words.
    `<g transform="translate(${left - 8} 56) scale(${84 / mark.height})">${mark.inside}</g>`,
    `<text x="${left}" y="172" font-family="${MONO}" font-weight="500" font-size="12" letter-spacing="1" fill="${look.muted}">${theme.name.toUpperCase()}</text>`,
    `<text x="${left}" y="232" font-family="${SERIF}" font-size="56" fill="${look.ink}">${SHEET_WORDS.heading}</text>`,
    `<text font-family="${SANS}" font-size="16" fill="${look.ink}">${lines(SHEET_WORDS.first, 54)
      .map((line, n) => `<tspan x="${left}" y="${272 + n * 22}">${line}</tspan>`)
      .join("")}</text>`,
    `<g transform="translate(${left - (codeWidth / size) * QUIET_ZONE} 318) scale(${codeWidth / size})" shape-rendering="crispEdges">`,
    `<path fill="${look.ink}" d="${modulesPath(modules)}"/>`,
    `</g>`,
    `<text x="${left}" y="${318 + codeWidth + 30}" font-family="${SANS}" font-size="14" fill="${look.muted}">${SHEET_WORDS.type}</text>`,
    `<text x="${left}" y="${318 + codeWidth + 54}" font-family="${MONO}" font-weight="500" font-size="18" fill="${look.ink}">${shown(theme.address)}</text>`,
    `<text x="${left}" y="748" font-family="${SERIF}" font-size="28" fill="${look.ink}">${SHEET_WORDS.signOff}</text>`,
    `</svg>`,
    ``,
  ].join("\n");
}

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** One file this script keeps: where it is, the address its code holds, and how it is drawn. */
export interface DoorFile {
  path: string;
  address: string;
  draw: () => string;
}

/** Every file: the core's code always, and the club's code and sheet when the checkout has its theme. */
export function doorFiles(): DoorFile[] {
  const plain = defaultTheme();
  const files: DoorFile[] = [{ path: here("../public/door-code.svg"), address: plain.address, draw: () => doorCodeSvg(plain) }];
  const folder = clubThemeFolder();
  if (folder) {
    const club = readTheme();
    const code = () => doorCodeSvg(club);
    const sheet = () => doorSheetSvg(club, readFileSync(join(folder, "public/favicon.svg"), "utf8"));
    files.push(
      { path: join(folder, "public/door-code.svg"), address: club.address, draw: code },
      { path: join(folder, "door-kit/door-code.svg"), address: club.address, draw: code },
      { path: join(folder, "door-kit/door-sheet.svg"), address: club.address, draw: sheet },
    );
  }
  return files;
}

/** Writes every file. */
function writeDoorFiles(): void {
  for (const { path, draw } of doorFiles()) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, draw());
    console.log(`Wrote ${path}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) writeDoorFiles();
