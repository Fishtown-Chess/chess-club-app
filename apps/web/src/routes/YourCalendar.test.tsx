import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CalendarEmail } from "@fscc/rules";
import type { CalendarStore, FeedAddresses } from "../calendar/calendar";
import { YourCalendar } from "./YourCalendar";

const FIRST: FeedAddresses = {
  webcal: "webcal://ref.supabase.co/functions/v1/calendar?token=aaaa",
  web: "https://ref.supabase.co/functions/v1/calendar?token=aaaa",
};
const SECOND: FeedAddresses = {
  webcal: "webcal://ref.supabase.co/functions/v1/calendar?token=bbbb",
  web: "https://ref.supabase.co/functions/v1/calendar?token=bbbb",
};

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

function store(overrides: Partial<CalendarStore> = {}): CalendarStore {
  return {
    loadFeed: () => Promise.resolve(FIRST),
    newFeed: () => Promise.resolve(SECOND),
    unsubscribe: () => Promise.resolve("off"),
    ...overrides,
  };
}

async function show(calendar: CalendarStore) {
  const view = render(<YourCalendar calendar={calendar} />);
  await settle();
  return view;
}

describe("your calendar on the profile", () => {
  it("offers the feed to subscribe to, and its address to copy for Google Calendar", async () => {
    await show(store());
    expect(screen.getByRole("heading", { level: 2, name: "Your calendar" })).toBeInTheDocument();
    expect(
      screen.getByText("Every meetup you have a space on, in your own calendar. It updates itself when a meetup moves or is cancelled."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Subscribe in your calendar" })).toHaveAttribute("href", FIRST.webcal);
    expect(screen.getByText(FIRST.web)).toHaveAccessibleDescription(
      "For Google Calendar, copy this address and add it under Other calendars, From URL. Google can take up to a day to show a change.",
    );
    expect(screen.getByText("Anyone with this address can see which meetups you're coming to, so keep it to yourself.")).toBeInTheDocument();
    // The demo's sample is the demo's alone.
    expect(screen.queryByRole("button", { name: "See a sample email" })).toBeNull();
  });

  it("copies the address, and says so; or says how to copy it by hand", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await show(store());
    fireEvent.click(screen.getByRole("button", { name: "Copy the address" }));
    await settle();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(FIRST.web);
    expect(screen.getByRole("status")).toHaveTextContent("Copied.");
    expect(screen.getByRole("status")).toHaveFocus();

    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    writeText.mockImplementation(() => Promise.reject(new Error("not allowed")));
    fireEvent.click(screen.getByRole("button", { name: "Copy the address" }));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("That didn't copy. Press and hold the address to copy it.");
    error.mockRestore();
  });

  it("asks before making a new address, says the old one stops working, and shows the new one", async () => {
    const making = deferred<FeedAddresses>();
    const newFeed = vi.fn(() => making.promise);
    await show(store({ newFeed }));
    fireEvent.click(screen.getByRole("button", { name: "Make a new address" }));
    expect(newFeed).not.toHaveBeenCalled();
    expect(
      screen.getByText("Make a new address? The old one stops working, so a calendar using it stops updating until you subscribe again."),
    ).toHaveFocus();
    // "Go back" leaves it as it was.
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    expect(newFeed).not.toHaveBeenCalled();
    // The keyboard goes back to the button that asked, on the next frame.
    await waitFor(() => expect(screen.getByRole("button", { name: "Make a new address" })).toHaveFocus());

    fireEvent.click(screen.getByRole("button", { name: "Make a new address" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, make a new one" }));
    expect(screen.getByRole("button", { name: "Making it" })).toBeDisabled();
    await settle(() => making.resolve(SECOND));
    expect(newFeed).toHaveBeenCalledOnce();
    expect(screen.getByRole("link", { name: "Subscribe in your calendar" })).toHaveAttribute("href", SECOND.webcal);
    expect(screen.getByText(SECOND.web)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Done. The old address has stopped working. Subscribe again with this one.");
    expect(screen.getByRole("status")).toHaveFocus();
  });

  it("says when a new address could not be made, and keeps the old one", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await show(store({ newFeed: () => Promise.reject(new Error("offline")) }));
    fireEvent.click(screen.getByRole("button", { name: "Make a new address" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, make a new one" }));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "That didn't make a new address. Check your connection and try again. The old one still works.",
    );
    expect(screen.getByRole("link", { name: "Subscribe in your calendar" })).toHaveAttribute("href", FIRST.webcal);
    expect(screen.getByRole("button", { name: "Make a new address" })).toBeEnabled();
    error.mockRestore();
  });

  it("says when the address could not be fetched", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await show(store({ loadFeed: () => Promise.reject(new Error("offline")) }));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("We couldn't fetch your calendar address. Check your connection and reload.");
    error.mockRestore();
  });

  it("shows the demo's sample email, its links as links", async () => {
    const email: CalendarEmail = {
      subject: "You're signed up: Swiss night 4, Friday, November 20",
      text: "Hi Ellie,\n\nWhen: Friday, November 20, 2026, 7:00 PM (Rookwood time)\nAdd to calendar: data:text/calendar,BEGIN\n\nStop calendar emails: http://localhost/unsubscribe?token=abc\n",
      html: "",
    };
    const sampleEmail = vi.fn(() => Promise.resolve(email));
    await show(store({ sampleEmail }));
    const button = screen.getByRole("button", { name: "See a sample email" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button);
    await settle();
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(sampleEmail).toHaveBeenCalledExactlyOnceWith(window.location.origin);
    expect(screen.getByText(email.subject)).toBeInTheDocument();
    expect(screen.getByText("When: Friday, November 20, 2026, 7:00 PM (Rookwood time)")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add to calendar" })).toHaveAttribute("download", "night.ics");
    expect(screen.getByRole("link", { name: "Stop calendar emails" })).toHaveAttribute("href", "http://localhost/unsubscribe?token=abc");
  });
});
