import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { CalendarStore, Unsubscribed } from "../calendar/calendar";
import { Unsubscribe } from "./Unsubscribe";

const TOKEN = "ab".repeat(32);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const settle = (run: () => void = () => {}) => act(() => Promise.resolve().then(run));

function at(path: string, unsubscribe: CalendarStore["unsubscribe"] | null) {
  const calendar: CalendarStore | null = unsubscribe
    ? { loadFeed: () => Promise.reject(new Error("not asked")), newFeed: () => Promise.reject(new Error("not asked")), unsubscribe }
    : null;
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Unsubscribe calendar={calendar} />
    </MemoryRouter>,
  );
}

describe("the calendar emails' unsubscribe page", () => {
  it("changes nothing on opening: it explains, and waits for the one button", () => {
    const unsubscribe = vi.fn<CalendarStore["unsubscribe"]>();
    at(`/unsubscribe?token=${TOKEN}`, unsubscribe);
    expect(screen.getByRole("heading", { level: 1, name: "Stop calendar emails" })).toBeInTheDocument();
    expect(
      screen.getByText(
        "We'll stop emailing you when you sign up for a meetup or the season, when a space opens up for you, when a meetup you signed up for moves or is cancelled, and to remind you of a meetup. Sign-in emails still come when you ask for one.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Changed your mind? Close this page and nothing changes.")).toBeInTheDocument();
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it("turns the emails off with the link's secret, and says so where the keyboard is", async () => {
    const going = deferred<Unsubscribed>();
    const unsubscribe = vi.fn(() => going.promise);
    at(`/unsubscribe?token=${TOKEN}`, unsubscribe);
    fireEvent.click(screen.getByRole("button", { name: "Stop calendar emails" }));
    expect(unsubscribe).toHaveBeenCalledExactlyOnceWith(TOKEN);
    expect(screen.getByRole("button", { name: "Stopping" })).toBeDisabled();
    await settle(() => going.resolve("off"));
    expect(screen.getByRole("status")).toHaveTextContent("Done. We won't email you about meetups any more.");
    expect(screen.getByRole("status")).toHaveFocus();
    expect(screen.getByText(/turn on "Send me calendar emails" on your profile/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Your profile" })).toHaveAttribute("href", "/me");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says a link that is nobody's doesn't work", async () => {
    at(`/unsubscribe?token=${TOKEN}`, () => Promise.resolve("bad-link"));
    fireEvent.click(screen.getByRole("button", { name: "Stop calendar emails" }));
    await settle();
    expect(screen.getByRole("heading", { level: 1, name: "This link doesn't work" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("It may have been copied only in part. You can turn calendar emails off on your profile instead.");
    expect(screen.getByRole("alert")).toHaveFocus();
  });

  it.each(["/unsubscribe", "/unsubscribe?token=abc", `/unsubscribe?token=${TOKEN.toUpperCase()}`])(
    "says %s doesn't work without asking anything",
    (path) => {
      const unsubscribe = vi.fn<CalendarStore["unsubscribe"]>();
      at(path, unsubscribe);
      expect(screen.getByRole("heading", { level: 1, name: "This link doesn't work" })).toBeInTheDocument();
      expect(screen.queryByRole("button")).toBeNull();
      expect(unsubscribe).not.toHaveBeenCalled();
    },
  );

  it("says when it didn't go through, and the button can be tapped again", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const unsubscribe = vi.fn<CalendarStore["unsubscribe"]>(() => Promise.reject(new Error("offline")));
    at(`/unsubscribe?token=${TOKEN}`, unsubscribe);
    fireEvent.click(screen.getByRole("button", { name: "Stop calendar emails" }));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("That didn't go through. Check your connection and try again.");
    expect(screen.getByRole("alert")).toHaveFocus();
    unsubscribe.mockImplementation(() => Promise.resolve("off"));
    fireEvent.click(screen.getByRole("button", { name: "Stop calendar emails" }));
    await settle();
    expect(screen.getByRole("status")).toHaveTextContent("Done.");
    error.mockRestore();
  });

  it("says it didn't go through in a build with nothing to send it to", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    at(`/unsubscribe?token=${TOKEN}`, null);
    fireEvent.click(screen.getByRole("button", { name: "Stop calendar emails" }));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("That didn't go through.");
    error.mockRestore();
  });
});
