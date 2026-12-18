// The wording in force: the club's own pieces where it wrote them, and the core's defaults for the
// rest. main.tsx sets it before anything is drawn, as it does the club's identity, and every screen
// reads it from here. Tests set the defaults (test-setup.ts), so they read the same whether or not a
// club's files are in the checkout.
import type { Wording } from "./types";

let wording: Wording | null = null;

export function theWording(): Wording {
  if (!wording) throw new Error("The wording was read before it was set");
  return wording;
}

export function setWording(next: Wording): void {
  wording = next;
}
