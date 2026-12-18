// @vitest-environment node
// The door code is printed once and has to keep working: it must hold the app's front door
// and nothing that changes, the committed pictures must be the ones door-code.ts draws, and they
// must actually scan. Each picture is read back from its file, square by square, and decoded with
// a QR reader that shares no code with the library that drew it. The core's own code is checked
// always, and a club's code and sheet when the checkout has its theme.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import jsQR from "jsqr";
import { QUIET_ZONE, doorCodeModules, doorCodeSvg, doorFiles, doorSheetSvg } from "./door-code.ts";
import { defaultTheme } from "./theme.ts";

const read = (path: string) => readFileSync(path, "utf8");
const root = fileURLToPath(new URL("../../..", import.meta.url));
/** Each file with its path from the top of the repository, which is what a failing test names. */
const files = doorFiles().map((file) => [relative(root, file.path), file] as const);

/** The dark squares of the code in an SVG this script drew, as the grid they make, border included. */
function gridFrom(svg: string): boolean[][] {
  const path = /<path fill="#[0-9A-F]{6}" d="([^"]+)"/.exec(svg)?.[1];
  if (!path) throw new Error("No code in the file");
  const squares = [...path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
  // Nothing in the path but squares.
  expect(squares.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join("")).toBe(path);
  const size = Math.max(...squares.flat()) + 1 + QUIET_ZONE;
  const grid = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  for (const [x, y] of squares) grid[y]![x] = true;
  return grid;
}

/** The grid as a picture a camera might see: `scale` pixels a square, dark on light. */
function decode(grid: boolean[][], scale = 6): string | null {
  const width = grid.length * scale;
  const pixels = new Uint8ClampedArray(width * width * 4);
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      const value = grid[Math.floor(y / scale)]![Math.floor(x / scale)] ? 20 : 242;
      pixels.set([value, value, value, 255], (y * width + x) * 4);
    }
  }
  return jsQR(pixels, width, width)?.data ?? null;
}

describe("the door code", () => {
  it.each(files)("%s holds a site's front door, and nothing that changes week to week", (_, file) => {
    const address = new URL(file.address);
    expect(address.protocol).toBe("https:");
    expect(address.pathname).toBe("/");
    expect(address.search).toBe("");
    expect(address.hash).toBe("");
    expect(address.href).toBe(file.address);
  });

  it.each(files)("%s is what door-code.ts draws (run `pnpm --filter @fscc/web door-code` if not)", (_, file) => {
    expect(read(file.path)).toBe(file.draw());
  });

  it.each(files)("%s scans, and opens the front door", (_, file) => {
    expect(decode(gridFrom(read(file.path)))).toBe(file.address);
  });

  it.each(files)("%s still scans with part of it spoiled", (_, file) => {
    const grid = gridFrom(read(file.path));
    // Turn every square of a five-by-five block on the left edge, halfway between the corner
    // markers, the wrong way, as a scuff or a fold would. Error correction Q is there for exactly this.
    const top = Math.floor((grid.length - 2 * QUIET_ZONE - 5) / 2);
    for (let y = QUIET_ZONE + top; y < QUIET_ZONE + top + 5; y++) {
      for (let x = QUIET_ZONE; x < QUIET_ZONE + 5; x++) grid[y]![x] = !grid[y]![x];
    }
    expect(decode(grid)).toBe(file.address);
  });

  it("would not hold anything else: a different address makes a different code", () => {
    const ours = JSON.stringify(doorCodeModules("https://example.com/"));
    expect(JSON.stringify(doorCodeModules("https://example.org/"))).not.toBe(ours);
  });

  it("is drawn in the theme's Paper colours: its ink on its paper", () => {
    const theme = { ...defaultTheme(), colors: { text: { dark: "#EEEEEE", light: "#0A0B0C" }, ground: { dark: "#000000", light: "#FAFBFC" } } };
    const svg = doorCodeSvg(theme);
    expect(svg).toContain('fill="#FAFBFC"/>');
    expect(svg).toContain('<path fill="#0A0B0C"');
  });
});

describe("the sheet for the door", () => {
  const theme = { ...defaultTheme(), name: "Riverside Chess", address: "https://riverside.example/" };
  const mark = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 70"><circle cx="50" cy="35" r="30"/></svg>';
  const sheet = doorSheetSvg(theme, mark);

  it("carries the club's name in capitals, its address to type, and a code that opens it", () => {
    expect(sheet).toContain(">RIVERSIDE CHESS</text>");
    expect(sheet).toContain(">riverside.example</text>");
    expect(decode(gridFrom(sheet))).toBe("https://riverside.example/");
  });

  it("draws the club's mark 84 points high, whatever size its file was drawn at", () => {
    expect(sheet).toContain('<g transform="translate(56 56) scale(1.2)"><circle cx="50" cy="35" r="30"/></g>');
  });

  it("refuses a mark it cannot place", () => {
    expect(() => doorSheetSvg(theme, "<svg><circle/></svg>")).toThrow(/viewBox/);
  });
});

describe("what a player downloads", () => {
  it("has nothing in it that draws or reads QR codes: the app shows the picture drawn here", () => {
    const sources = readdirSync(new URL("../src", import.meta.url), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.(ts|tsx)$/.test(entry.name))
      .map((entry) => join(entry.parentPath, entry.name));
    expect(sources.length).toBeGreaterThan(50);
    for (const file of sources) expect(readFileSync(file, "utf8"), file).not.toMatch(/from "(uqr|jsqr)"/);
  });
});
