import { render } from "@testing-library/react";
import { usePrintUnfolded } from "./usePrintUnfolded";

function Page() {
  usePrintUnfolded();
  return (
    <>
      <details data-testid="folded">
        <summary>Round 1</summary>
        <p>Board 1</p>
      </details>
      <details data-testid="open" open>
        <summary>Round 2</summary>
        <p>Board 1</p>
      </details>
    </>
  );
}

const folds = (container: HTMLElement) => [...container.querySelectorAll("details")].map((fold) => fold.open);
const print = (name: "beforeprint" | "afterprint") => window.dispatchEvent(new Event(name));

describe("usePrintUnfolded", () => {
  it("opens what is folded for the print, and folds the same ones again after", () => {
    const { container } = render(<Page />);
    expect(folds(container)).toEqual([false, true]);
    print("beforeprint");
    expect(folds(container)).toEqual([true, true]);
    print("afterprint");
    // The one the reader had opened stays open.
    expect(folds(container)).toEqual([false, true]);
  });

  it("folds everything it opened even when the browser says 'before' twice", () => {
    const { container } = render(<Page />);
    print("beforeprint");
    print("beforeprint");
    print("afterprint");
    expect(folds(container)).toEqual([false, true]);
  });

  it("leaves the page alone once the screen is gone", () => {
    const { container, unmount } = render(<Page />);
    unmount();
    document.body.append(container);
    container.innerHTML = "<details><summary>Round 1</summary></details>";
    print("beforeprint");
    expect(folds(container)).toEqual([false]);
    container.remove();
  });
});
