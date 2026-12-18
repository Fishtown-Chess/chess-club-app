import { fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { useClearOfStrip } from "./useClearOfStrip";

/** A page with a button near the foot of the screen and, once a tap is refused, the strip. */
function Page() {
  const page = useRef<HTMLElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [said, setSaid] = useState<number | null>(null);
  const [settled, setSettled] = useState(false);
  useClearOfStrip(page, strip, said);
  return (
    <section ref={page}>
      <button type="button" onClick={() => setSaid(Date.now())}>
        Pair round 2
      </button>
      {/* A result tapped on a game another phone settled first: the row now offers "Correct it". */}
      {settled ? (
        <button type="button">Correct it</button>
      ) : (
        <button
          type="button"
          onClick={() => {
            setSettled(true);
            setSaid(Date.now());
          }}
        >
          Ana won
        </button>
      )}
      <button type="button">Check in</button>
      {said !== null && (
        <div className="night-said" ref={strip}>
          <p role="alert">That changed on another phone before this got there.</p>
          <button type="button" onClick={() => setSaid(null)}>
            OK
          </button>
        </div>
      )}
    </section>
  );
}

/** Puts an element at this place on an 844px screen. */
function placeAt(element: Element, top: number, bottom: number) {
  element.getBoundingClientRect = () => ({ top, bottom, left: 0, right: 390, width: 390, height: bottom - top, x: 0, y: top }) as DOMRect;
}

describe("keeping a tapped control clear of the message strip", () => {
  afterEach(() => vi.restoreAllMocks());

  it("scrolls the control just tapped up above the strip when the strip comes up over it", () => {
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    render(<Page />);
    const pair = screen.getByRole("button", { name: "Pair round 2" });
    placeAt(pair, 760, 808);
    // The strip lays itself out when it appears: 180px tall at the foot of the screen.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ top: 664, bottom: 844 } as DOMRect);
    fireEvent.click(pair);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    // 808 + 16 - 664: the button's foot, with room under it, above the strip's top.
    expect(scrollBy).toHaveBeenCalledWith({ top: 160 });
  });

  it("keeps the place of the tap clear when the control there has given way to another", () => {
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    render(<Page />);
    const result = screen.getByRole("button", { name: "Ana won" });
    placeAt(result, 700, 748);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ top: 664, bottom: 844 } as DOMRect);
    fireEvent.click(result);
    expect(screen.getByRole("button", { name: "Correct it" })).toBeInTheDocument();
    expect(scrollBy).toHaveBeenCalledWith({ top: 100 });
  });

  it("leaves the page where it is when the strip covers nothing that was tapped", () => {
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    render(<Page />);
    const pair = screen.getByRole("button", { name: "Pair round 2" });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ top: 664, bottom: 844 } as DOMRect);
    placeAt(pair, 200, 248);
    fireEvent.click(pair);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(scrollBy).not.toHaveBeenCalled();
  });
});
