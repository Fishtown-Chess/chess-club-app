// Printing a page prints what it has folded away as well: a closed night's pairings sit
// under "Round 1", "Round 2", and a sheet of paper has nothing to tap. The stylesheet cannot open a
// <details> in every browser, so this does, for as long as the print takes.
import { useEffect } from "react";

/** Opens every folded <details> when the page is about to print, and folds the same ones again after. */
export function usePrintUnfolded() {
  useEffect(() => {
    let unfolded: HTMLDetailsElement[] = [];
    const before = () => {
      // Twice in a row without an "after" between: keep the first list, so nothing stays open.
      if (unfolded.length > 0) return;
      unfolded = [...document.querySelectorAll<HTMLDetailsElement>("details:not([open])")];
      for (const fold of unfolded) fold.open = true;
    };
    const after = () => {
      for (const fold of unfolded) fold.open = false;
      unfolded = [];
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
      after();
    };
  }, []);
}
