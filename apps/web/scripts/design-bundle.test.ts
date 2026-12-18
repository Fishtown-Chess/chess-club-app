// @vitest-environment node
// The club's designer works from the cards in design/design-system/components, which are drawn
// with bundle.css. Copied by hand, it lagged a whole stylesheet behind the app (the header's
// circle and its dot, the bottom sheet, the list cards were missing). This fails the moment the
// two differ, so a change to styles.css arrives in the design system in the same commit.
import { readFileSync } from "node:fs";
import { BUNDLE, designBundle, designBundleNow } from "./design-bundle.ts";

const tokens = JSON.parse(
  readFileSync(new URL("../../../design/design-system/tokens.json", import.meta.url), "utf8"),
) as Parameters<typeof designBundle>[1];

describe("the design system's bundle.css", () => {
  it("is the app's stylesheet as it is now", () => {
    const want = designBundleNow().split("\n");
    // A checkout that turns line endings into CRLF changes nothing that matters.
    const have = readFileSync(BUNDLE, "utf8").replace(/\r\n/g, "\n").split("\n");
    const first = want.findIndex((line, at) => line !== have[at]);
    const differs = first === -1 && have.length !== want.length ? want.length : first;
    expect(
      differs,
      `design/design-system/components/bundle.css differs from apps/web/src/styles.css from its line ${differs + 1}. ` +
        "Run `pnpm --filter @fscc/web design-bundle` and commit bundle.css.",
    ).toBe(-1);
  });

  it("holds every line of the stylesheet, after the type styles it reads", () => {
    const styles = "/* Where the tokens come from. */\n\n.button {\n  font: var(--type-body);\n}\n";
    const bundle = designBundle(styles, tokens);
    expect(bundle).toContain("\n:root {\n  --type-display-xl: 400 72px/68px var(--font-display);\n");
    expect(bundle).toContain("  --type-label: 500 12px/16px var(--font-mono);\n}\n");
    expect(bundle.endsWith("}\n\n.button {\n  font: var(--type-body);\n}\n")).toBe(true);
    expect(bundle).not.toContain("Where the tokens come from");
  });
});
