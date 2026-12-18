// @vitest-environment node
// The colour a phone paints its status bar comes from two places: the page's own
// <meta name="theme-color">, which a browser tab uses, and the manifest's theme_color, which the
// app uses once it is on the home screen. They once disagreed (the page black, the manifest red),
// so an installed app had a red bar over a black page. Both are the palette's ground colour: the
// core's in the core's files, and a club's own in its manifest when the checkout has its theme,
// where the build sets the page to match (themedPage in theme.ts).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { clubThemeFolder, coreTokens, readTheme, themeColor, themedTokens } from "./theme.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
type Manifest = { theme_color: string; background_color: string };

const ground = themeColor(coreTokens(), "ground", "dark");
const manifest = JSON.parse(read("../public/site.webmanifest")) as Manifest;
const page = /<meta name="theme-color" content="([^"]+)"/.exec(read("../index.html"))?.[1];

describe("the theme colour", () => {
  it("is the ground colour on the page", () => {
    expect(ground).toMatch(/^#[0-9A-F]{6}$/);
    expect(page).toBe(ground);
  });

  it("is the same in the manifest, so an installed app's status bar matches the page under it", () => {
    expect(manifest.theme_color).toBe(page);
    expect(manifest.background_color).toBe(page);
  });

  const folder = clubThemeFolder();
  const clubs = folder ? join(folder, "public/site.webmanifest") : "";
  it.skipIf(!existsSync(clubs))("is the club's own ground in the club's manifest, as the build sets it on the page", () => {
    const clubGround = themeColor(themedTokens(coreTokens(), readTheme()), "ground", "dark");
    const clubManifest = JSON.parse(readFileSync(clubs, "utf8")) as Manifest;
    expect(clubManifest.theme_color).toBe(clubGround);
    expect(clubManifest.background_color).toBe(clubGround);
  });
});
