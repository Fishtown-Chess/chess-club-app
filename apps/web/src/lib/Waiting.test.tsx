import { act, render, screen } from "@testing-library/react";
import { LOAD_FAILED, SettingUp, TAKING_A_WHILE, Waiting } from "./Waiting";

// The line says what is loading, beside a ticking clock, after 300ms, and adds a
// line about the connection after 8s.
describe("the loading line", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

  it("keeps its status region in the page from the start, empty for the first 300ms", () => {
    render(<SettingUp what="tonight" />);
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    wait(299);
    expect(status).toBeEmptyDOMElement();
    wait(1);
    expect(status).toHaveTextContent(/^Loading tonight…$/);
    // The same region: a screen reader hears the words added to it, once.
    expect(screen.getByRole("status")).toBe(status);
  });

  it("says only 'Loading…' when the screen does not say what", () => {
    render(<SettingUp />);
    wait(300);
    expect(screen.getByRole("status")).toHaveTextContent(/^Loading…$/);
  });

  it("draws the clock beside the words, hidden from a screen reader", () => {
    const { container } = render(<SettingUp what="the season" />);
    expect(container.querySelector("svg")).toBeNull();
    wait(300);
    const clock = container.querySelector("svg.loading-clock");
    expect(clock).toHaveAttribute("aria-hidden", "true");
    expect(clock?.closest("[role=status]")).toBe(screen.getByRole("status"));
    expect(screen.getByRole("status")).toHaveTextContent(/^Loading the season…$/);
  });

  it("adds a line about the connection after 8 seconds, and is not the error", () => {
    render(<SettingUp what="your games" />);
    wait(7999);
    expect(screen.queryByText(TAKING_A_WHILE)).toBeNull();
    wait(1);
    expect(screen.getByRole("status")).toHaveTextContent("Loading your games…This is taking a while. Check your connection.");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("leaves no timer running once it is gone", () => {
    const { unmount } = render(<SettingUp />);
    expect(vi.getTimerCount()).toBe(2);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("passes what is loading through Waiting, and still says when it failed", () => {
    const { rerender } = render(<Waiting loaded={{ name: "loading" }} what="people" />);
    wait(300);
    expect(screen.getByRole("status")).toHaveTextContent("Loading people…");
    rerender(<Waiting loaded={{ name: "failed" }} what="people" />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent(LOAD_FAILED);
  });
});
