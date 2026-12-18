// For the tests: which of a screen's two forms is showing. jsdom reads no
// stylesheet and knows no container queries, so every cell of both forms is in what a test sees and
// in a link's name. These put the one rule that matters in the page, as styles.css does at each
// width: below 900px what only a wide screen shows is display: none, and above it what only a
// phone shows is. jsdom honours display: none from a style element, so a screen reader's view of
// the page (a role's name, what is hidden) comes out as it would at that width.
import { afterEach } from "vitest";

// The header is the other thing that has two forms: a phone has the menu's
// button, a laptop the links in a row. The page is the width that decides there, not the shell.
const PHONE = ".wide-only, .wide-head, .nav-row, .laptop-only { display: none; }";
const LAPTOP = ".phone-only, .menu-button { display: none; }";

let shown: HTMLStyleElement | null = null;

function at(rule: string) {
  shown?.remove();
  shown = document.createElement("style");
  shown.textContent = rule;
  document.head.append(shown);
}

/** The screen as a phone has it: what only a wide screen shows is out. */
export function onAPhone() {
  at(PHONE);
}

/** The screen as a laptop has it, once the shell is 900px or more: what only a phone shows is out. */
export function onALaptop() {
  at(LAPTOP);
}

afterEach(() => {
  shown?.remove();
  shown = null;
});

/**
 * The words a phone shows in a node, leaving out what only a wide screen does: for checking a
 * row's text, which textContent takes from both forms. Runs of spaces count as one, and none at the ends.
 */
export function phoneText(node: Element): string {
  const copy = node.cloneNode(true) as Element;
  for (const wide of copy.querySelectorAll(".wide-only, .wide-head")) wide.remove();
  // The spaces between the wide cells stay behind: collapsed, as a browser shows them.
  return (copy.textContent ?? "").replace(/[ \t\n]+/g, " ").trim();
}
