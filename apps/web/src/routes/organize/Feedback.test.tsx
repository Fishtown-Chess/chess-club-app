import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { FeedbackStore, NightAnswers } from "../../feedback/feedback";
import { onALaptop } from "../../test-widths";
import { WhatPlayersSaid } from "./Feedback";

const NOW = new Date("2026-11-24T18:00:00Z");

const nights: NightAnswers[] = [
  // Closed last night: nobody has answered yet.
  { night: { id: "n3", name: "Swiss night 3", startsAt: "2026-11-23T00:00:00Z" }, played: 9, answers: [] },
  {
    night: { id: "n2", name: "Swiss night 2", startsAt: "2026-11-16T00:00:00Z" },
    played: 12,
    answers: [
      { choice: "not_great", comment: "Too loud by the bar." },
      { choice: "great", comment: null },
      { choice: "great", comment: "Five rounds is right." },
      { choice: "fine", comment: "More clocks." },
      { choice: "great", comment: null },
      { choice: "great", comment: null },
      { choice: "fine", comment: null },
    ],
  },
  // Nobody answered about this one, and it is not the latest: not listed.
  { night: { id: "n1", name: "Swiss night 1", startsAt: "2026-11-09T00:00:00Z" }, played: 10, answers: [] },
];

function fakeStore(overrides: Partial<FeedbackStore> = {}) {
  const store = {
    loadHome: vi.fn<FeedbackStore["loadHome"]>(() => Promise.resolve({ ask: null })),
    answer: vi.fn<FeedbackStore["answer"]>(() => Promise.resolve("key")),
    addLine: vi.fn<FeedbackStore["addLine"]>(() => Promise.resolve()),
    skip: vi.fn<FeedbackStore["skip"]>(() => Promise.resolve()),
    loadAnswers: vi.fn<FeedbackStore["loadAnswers"]>(() => Promise.resolve(nights)),
    ...overrides,
  };
  return store;
}

function show(store: FeedbackStore) {
  return render(
    <MemoryRouter>
      <WhatPlayersSaid feedback={store} now={() => NOW} />
    </MemoryRouter>,
  );
}

const nightOf = (name: string) => screen.findByRole("region", { name });

describe("what players said: the organizer's screen", () => {
  afterEach(() => vi.restoreAllMocks());

  it("lists the answers night by night, newest first: how many answered, the count of each choice, and the lines", async () => {
    show(fakeStore());
    const night = await nightOf("Swiss night 2");
    expect(within(night).getByRole("heading", { level: 3 })).toHaveTextContent("Swiss night 2 · Sunday, November 15");
    expect(within(night).getByText("7 of 12 players answered.")).toBeInTheDocument();
    const counts = within(night).getAllByRole("term").map((term) => [term.textContent, term.nextElementSibling?.textContent]);
    expect(counts).toEqual([
      ["Great", "4"],
      ["Fine", "2"],
      ["Not great", "1"],
    ]);
    const lines = within(within(night).getByRole("list", { name: "What they added about Swiss night 2" })).getAllByRole("listitem");
    // By answer, then by the words: not the order they arrived in.
    expect(lines.map((line) => line.textContent)).toEqual(["Five rounds is right.Great", "More clocks.Fine", "Too loud by the bar.Not great"]);
    expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual([
      "Swiss night 3 · Sunday, November 22",
      "Swiss night 2 · Sunday, November 15",
    ]);
  });

  // On a laptop the answers go wide, a row a night. The markup is the phone's:
  // the stylesheet lays each night out in a row under headings for the eye, and each figure keeps
  // its word for a screen reader. Still no name anywhere.
  describe("on a wide screen", () => {
    it("has headings over the columns for the eye: the night, how many answered, each answer, and what they added", async () => {
      show(fakeStore());
      await nightOf("Swiss night 2");
      const section = screen.getByRole("heading", { level: 2, name: "How the meetups went" }).closest("section")!;
      expect(section).toHaveClass("goes-wide", "said-nights");
      expect(section.closest("section.tonight")).toHaveClass("wide");
      const head = section.querySelector(".wide-head")!;
      expect(head).toHaveAttribute("aria-hidden", "true");
      expect([...head.children].map((cell) => cell.textContent)).toEqual(["Meetup", "Answered", "Great", "Fine", "Not great", "What they added"]);
    });

    it("keeps each count's word beside it for a screen reader on a laptop", async () => {
      onALaptop();
      show(fakeStore());
      const night = await nightOf("Swiss night 2");
      // The words are out of sight on a laptop, not out of what is heard: the headings are aria-hidden.
      const counts = within(night).getAllByRole("term").map((term) => [term.textContent, term.nextElementSibling?.textContent]);
      expect(counts).toEqual([
        ["Great", "4"],
        ["Fine", "2"],
        ["Not great", "1"],
      ]);
    });
  });

  it("shows the latest night as waiting when nobody has answered, and leaves out older nights nobody answered about", async () => {
    show(fakeStore());
    const latest = await nightOf("Swiss night 3");
    expect(within(latest).getByText("Nobody has answered yet. 9 played.")).toBeInTheDocument();
    expect(within(latest).queryByRole("term")).toBeNull();
    expect(screen.queryByRole("region", { name: "Swiss night 1" })).toBeNull();
  });

  it("names nobody: an answer has a choice and a line, and the screen says so", async () => {
    show(fakeStore());
    await nightOf("Swiss night 2");
    expect(screen.getByText(/Answers come without a name: nobody can see who gave which, here or anywhere in the app\./)).toBeInTheDocument();
  });

  it("says so before any night has closed", async () => {
    show(fakeStore({ loadAnswers: vi.fn(() => Promise.resolve([])) }));
    expect(await screen.findByText("No meetup has closed yet. Answers show up here after the first one does.")).toBeInTheDocument();
  });

  it("says it could not fetch when the read fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    show(fakeStore({ loadAnswers: vi.fn(() => Promise.reject(new Error("offline"))) }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't fetch that. Check your connection and reload.");
    expect(screen.getByRole("link", { name: "Back to Organize" })).toHaveAttribute("href", "/organize");
  });

  // The club's note is gone from the app, so there is nothing to write here.
  it("has no box for a note to players, and nothing headed You said, we did", async () => {
    show(fakeStore());
    await nightOf("Swiss night 2");
    expect(screen.queryByRole("heading", { name: "You said, we did" })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("has no em dashes and no exclamation marks", async () => {
    const { container } = show(fakeStore());
    await nightOf("Swiss night 2");
    expect(container.textContent).not.toMatch(/[—!]/);
  });
});
