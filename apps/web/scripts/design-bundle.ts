// The design system's component cards (design/design-system/components) are drawn with
// bundle.css, which is this app's stylesheet. It used to be copied across by hand, and fell two
// days behind: the cards showed screens the app no longer had. This script writes it, and
// design-bundle.test.ts fails when the committed file is not what this writes.
//
// Run `pnpm --filter @fscc/web design-bundle` after changing src/styles.css, or the type styles in
// design/design-system/tokens.json.
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { tokensToCss } from "./tokens.ts";

type Tokens = Parameters<typeof tokensToCss>[0];

export const BUNDLE = new URL("../../../design/design-system/components/bundle.css", import.meta.url);
const STYLES = new URL("../src/styles.css", import.meta.url);
const TOKENS = new URL("../../../design/design-system/tokens.json", import.meta.url);

const HEADER = `/* The app's stylesheet, apps/web/src/styles.css, written here by apps/web/scripts/design-bundle.ts.
   Do not edit: change styles.css and run \`pnpm --filter @fscc/web design-bundle\`. Colors, families,
   spacing and radii come from tokens.css. The app's build also writes each type style as a font
   shorthand (apps/web/scripts/tokens.ts); they are repeated here from tokens.json because the
   design system's tokens.css carries type styles as classes, not variables. */`;

/** bundle.css as it should be: the stylesheet whole, after the type styles it reads. */
export function designBundle(styles: string, tokens: Tokens): string {
  const typeStyles = tokensToCss(tokens)
    .split("\n")
    .filter((line) => line.startsWith("  --type-"));
  // The stylesheet opens by saying where its tokens come from, which the header says here instead.
  const body = styles.replace(/^\/\*[\s\S]*?\*\/\n/, "");
  return [HEADER, ":root {", ...typeStyles, "}", body].join("\n");
}

/** bundle.css as it should be, from the files on disk. */
export function designBundleNow(): string {
  return designBundle(readFileSync(STYLES, "utf8"), JSON.parse(readFileSync(TOKENS, "utf8")) as Tokens);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) writeFileSync(BUNDLE, designBundleNow());
