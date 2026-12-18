// A club's look: its name on the page before the app has loaded, its colours, its mark and icons,
// and the address its door code holds.
//
// The core has a plain one (src/club-defaults/theme/theme.json, the files in public/, the palette in
// design/design-system/tokens.json). A club that wants its own puts a folder at the top of the
// repository:
//
//   club/theme/theme.json    its name, its address, and any of the palette's colours it changes
//   club/theme/public/       files served in place of the ones in apps/web/public: the mark
//                            (favicon.svg), the icons, site.webmanifest, door-code.svg
//
// The build reads the club's when the folder is there and the core's when it is not, so a checkout
// without one builds a plain app. Nothing here reaches the database: what a club is called once
// the app is running, and its time zone and addresses, are in its settings row.
import { cpSync, createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import type { Theme } from "../src/theme/types.ts";
import { tokensToCss, type Tokens } from "./tokens.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** The club's folder, whether or not this checkout has one. */
export const CLUB_THEME = here("../../../club/theme");
const DEFAULT_THEME = here("../src/club-defaults/theme/theme.json");
const TOKENS = here("../../../design/design-system/tokens.json");

/** The folder the club's theme is read from, or null when the checkout has none. */
export function clubThemeFolder(): string | null {
  return existsSync(join(CLUB_THEME, "theme.json")) ? CLUB_THEME : null;
}

/** The core's plain theme. */
export function defaultTheme(): Theme {
  return checked(JSON.parse(readFileSync(DEFAULT_THEME, "utf8")), DEFAULT_THEME);
}

/** The club's theme when the checkout has one, the core's when not. */
export function readTheme(): Theme {
  const folder = clubThemeFolder();
  if (!folder) return defaultTheme();
  const file = join(folder, "theme.json");
  return checked(JSON.parse(readFileSync(file, "utf8")), file);
}

/** Stops the build on a theme that would draw a broken page, naming the file and what is wrong with it. */
function checked(value: unknown, file: string): Theme {
  const theme = value as Partial<Theme>;
  const wrong = (what: string): never => {
    throw new Error(`${file}: ${what}`);
  };
  if (typeof theme.name !== "string" || theme.name.trim() === "") wrong(`"name" must be the club's name`);
  if (typeof theme.address !== "string" || !/^https:\/\/[^/?#]+\/$/.test(theme.address)) {
    wrong(`"address" must be the site's front door, like https://example.com/`);
  }
  for (const [name, value] of Object.entries(theme.colors ?? {})) {
    for (const mode of ["dark", "light"] as const) {
      if (!/^#[0-9A-F]{6}$/.test(value[mode])) wrong(`colour "${name}" needs "${mode}" as six capital hex digits, like #1A2B3C`);
    }
  }
  return { name: theme.name!, address: theme.address!, colors: theme.colors ?? {} };
}

/** The core's tokens, as design/design-system/tokens.json has them. */
export function coreTokens(): Tokens {
  return JSON.parse(readFileSync(TOKENS, "utf8")) as Tokens;
}

/**
 * The tokens with the club's colours in place of the core's. A club changes a colour by its name
 * in the palette; a name the palette does not have is a mistake, and says so.
 */
export function themedTokens(tokens: Tokens, theme: Theme): Tokens {
  const known = new Set(tokens.color.tokens.map((token) => token.name));
  for (const name of Object.keys(theme.colors)) {
    if (!known.has(name)) throw new Error(`The theme changes a colour the palette does not have: "${name}"`);
  }
  return {
    ...tokens,
    color: {
      ...tokens.color,
      tokens: tokens.color.tokens.map((token) => ({ ...token, value: theme.colors[token.name] ?? token.value })),
    },
  };
}

/** One colour of the themed palette, in the Night or the Paper look. */
export function themeColor(tokens: Tokens, name: string, mode: "dark" | "light"): string {
  const token = tokens.color.tokens.find((t) => t.name === name);
  if (!token) throw new Error(`The palette has no colour "${name}"`);
  return token.value[mode];
}

const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * index.html with the club's name as its title and the club's ground as the colour a phone paints
 * its status bar. The app sets the title again once it is running; this is what a tab says until then.
 */
export function themedPage(html: string, theme: Theme, ground: string): string {
  const title = /<title>[^<]*<\/title>/;
  const color = /<meta name="theme-color" content="[^"]*" \/>/;
  if (!title.test(html) || !color.test(html)) throw new Error("index.html has no <title> or no theme-color to set");
  return html
    .replace(title, () => `<title>${escaped(theme.name)}</title>`)
    .replace(color, () => `<meta name="theme-color" content="${ground}" />`);
}

const TYPES: Record<string, string> = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
};

/**
 * Vite plugin. At the start of every dev server and build it writes the CSS custom properties
 * from the themed tokens; it sets the page's title and status bar colour; and it has the club's
 * public files stand in for the core's, served first in development and copied over them in a build.
 */
export function clubTheme(css: string): Plugin {
  let outDir = "";
  const theme = readTheme();
  const tokens = themedTokens(coreTokens(), theme);
  const folder = clubThemeFolder();
  const clubPublic = folder && existsSync(join(folder, "public")) ? join(folder, "public") : null;
  return {
    name: "fscc-club-theme",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    buildStart() {
      mkdirSync(dirname(css), { recursive: true });
      writeFileSync(css, tokensToCss(tokens));
    },
    transformIndexHtml(html) {
      return themedPage(html, theme, themeColor(tokens, "ground", "dark"));
    },
    configureServer(server) {
      if (!clubPublic) return;
      server.middlewares.use((request, response, next) => {
        let path: string;
        try {
          path = normalize(decodeURIComponent((request.url ?? "/").split("?")[0]!));
        } catch {
          // An address that does not decode is nobody's file. Vite answers it.
          return next();
        }
        const file = join(clubPublic, path);
        if (path === "/" || !file.startsWith(clubPublic) || !existsSync(file) || !statSync(file).isFile()) return next();
        response.setHeader("Content-Type", TYPES[extname(file)] ?? "application/octet-stream");
        createReadStream(file).pipe(response);
      });
    },
    closeBundle() {
      if (clubPublic && existsSync(outDir)) cpSync(clubPublic, outDir, { recursive: true });
    },
  };
}
