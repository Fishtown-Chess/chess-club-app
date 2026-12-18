import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AuthContext, type AuthValue, type Session } from "../auth/auth";
import { TurnTakenError, type FeedbackStore, type HomeCards as Cards, type NightToAsk } from "../feedback/feedback";
import { HomeCards, SETTLE_MS } from "./HomeCards";
import { NightOnScreen } from "./night-on-screen";

const ELLIE = "u-ellie";
const sessionOf = (id: string, name: string): Session => ({
  user: { id, email: `${id}@example.com` },
  profile: { displayName: name, confirmed: true },
  roles: ["player"],
});
const authOf = (session: Session): AuthValue => ({
  state: { status: "signed-in", session },
  refresh: () => Promise.resolve(),
  signOut: () => Promise.resolve(),
});

// The night closed three hours ago: the home screen still calls it tonight.
const NOW = new Date("2026-11-16T00:00:00Z");
const NIGHT: NightToAsk = { eventId: "n4", name: "Swiss night 4", startsAt: "2026-11-15T21:00:00Z" };

/**
 * A store that keeps the database's promise: once the player has answered or skipped, the night
 * is not due again.
 */
function fakeStore(start: Cards, overrides: Partial<FeedbackStore> = {}) {
  const state = { ...start };
  const store = {
    loadHome: vi.fn<FeedbackStore["loadHome"]>(() => Promise.resolve({ ...state })),
    answer: vi.fn<FeedbackStore["answer"]>(() => {
      state.ask = null;
      return Promise.resolve("answer-key");
    }),
    addLine: vi.fn<FeedbackStore["addLine"]>(() => Promise.resolve()),
    skip: vi.fn<FeedbackStore["skip"]>(() => {
      state.ask = null;
      return Promise.resolve();
    }),
    loadAnswers: vi.fn<FeedbackStore["loadAnswers"]>(() => Promise.resolve([])),
    ...overrides,
  };
  return store;
}

/** The cards as the home screen shows them, with no wait before a tap counts unless the test is about that. */
function show(store: FeedbackStore, { session = sessionOf(ELLIE, "Ellie Park"), settleMs = 0, now = NOW } = {}) {
  const view = (who: Session) => (
    <AuthContext.Provider value={authOf(who)}>
      <HomeCards feedback={store} now={() => now} settleMs={settleMs} />
    </AuthContext.Provider>
  );
  const rendered = render(view(session));
  return { ...rendered, as: (who: Session) => rendered.rerender(view(who)) };
}

/** The player comes back to the app: the phone shows the tab again. */
function comeBack() {
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

const question = () => screen.findByRole("region", { name: "How was the meetup?" });
const settle = () => act(() => Promise.resolve());

describe("how was tonight: the card", () => {
  afterEach(() => vi.restoreAllMocks());

  it("asks a player who was in the night how it went, with three answers and a way to skip", async () => {
    const store = fakeStore({ ask: NIGHT });
    show(store);
    const card = await question();
    expect(store.loadHome).toHaveBeenCalledWith(ELLIE);
    expect(within(within(card).getByRole("group", { name: "How was the meetup?" })).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Great",
      "Fine",
      "Not great",
    ]);
    expect(within(card).getByRole("button", { name: "Skip" })).toBeEnabled();
    expect(within(card).getByText("Organizers see the answers, not who gave them.")).toBeInTheDocument();
  });

  it("names the night once it is no longer tonight's", async () => {
    show(fakeStore({ ask: NIGHT }), { now: new Date("2026-11-22T22:30:00Z") });
    expect(await screen.findByRole("region", { name: "How was Swiss night 4?" })).toBeInTheDocument();
  });

  // With the next night on the home screen, "How was the meetup?" sat under that night's
  // card and read as a question about it. It names the night it asks about.
  it("names the night when the home screen shows another one", async () => {
    render(
      <AuthContext.Provider value={authOf(sessionOf(ELLIE, "Ellie Park"))}>
        <NightOnScreen.Provider value="n5">
          <HomeCards feedback={fakeStore({ ask: NIGHT })} now={() => NOW} settleMs={0} />
        </NightOnScreen.Provider>
      </AuthContext.Provider>,
    );
    const card = await screen.findByRole("region", { name: "How was Swiss night 4?" });
    expect(within(card).getByRole("group", { name: "How was Swiss night 4?" })).toBeInTheDocument();
    expect(screen.queryByText("How was the meetup?")).toBeNull();
  });

  it("asks about tonight under the night it asks about", async () => {
    render(
      <AuthContext.Provider value={authOf(sessionOf(ELLIE, "Ellie Park"))}>
        <NightOnScreen.Provider value="n4">
          <HomeCards feedback={fakeStore({ ask: NIGHT })} now={() => NOW} settleMs={0} />
        </NightOnScreen.Provider>
      </AuthContext.Provider>,
    );
    expect(await screen.findByRole("region", { name: "How was the meetup?" })).toBeInTheDocument();
  });

  it("is not shown to someone who did not play", async () => {
    const store = fakeStore({ ask: null });
    const { container } = show(store);
    await settle();
    expect(store.loadHome).toHaveBeenCalledTimes(1);
    expect(container).toBeEmptyDOMElement();
  });

  it("takes an answer in one tap, then offers one line and sends it", async () => {
    const store = fakeStore({ ask: NIGHT });
    show(store);
    fireEvent.click(within(await question()).getByRole("button", { name: "Not great" }));
    expect(store.answer).toHaveBeenCalledWith("n4", "not_great");
    // The answer is kept before the line is asked for: leaving now loses nothing.
    const line = await screen.findByLabelText("Anything you wish the meetup or the app did?");
    expect(line).toHaveAttribute("maxLength", "200");
    // A screen reader hears what the card says next; the field does not take the keyboard, which would open it on a phone.
    await waitFor(() => expect(screen.getByText("Thanks.")).toHaveFocus());
    expect(screen.getByText("One line, if you like. Organizers read it without your name.")).toBeInTheDocument();

    fireEvent.change(line, { target: { value: "  Round 2 was paired   while I was at the bar. " } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Thanks. See you at the board.");
    expect(store.addLine).toHaveBeenCalledWith("answer-key", "Round 2 was paired while I was at the bar.");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("ends without a line on \"No, that's all\", or on Send with nothing written", async () => {
    const store = fakeStore({ ask: NIGHT });
    const first = show(store);
    fireEvent.click(within(await question()).getByRole("button", { name: "Great" }));
    fireEvent.click(await screen.findByRole("button", { name: "No, that's all" }));
    expect(screen.getByRole("status")).toHaveTextContent("Thanks. See you at the board.");
    first.unmount();

    const again = fakeStore({ ask: NIGHT });
    show(again);
    fireEvent.click(within(await question()).getByRole("button", { name: "Fine" }));
    fireEvent.change(await screen.findByLabelText("Anything you wish the meetup or the app did?"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(screen.getByRole("status")).toHaveTextContent("Thanks. See you at the board.");
    expect(store.addLine).not.toHaveBeenCalled();
    expect(again.addLine).not.toHaveBeenCalled();
  });

  it("skips in one tap, and the card goes", async () => {
    const store = fakeStore({ ask: NIGHT });
    const { container } = show(store);
    fireEvent.click(within(await question()).getByRole("button", { name: "Skip" }));
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(store.skip).toHaveBeenCalledWith("n4");
    expect(store.answer).not.toHaveBeenCalled();
  });

  it("is not shown twice: after an answer the next visit has no card", async () => {
    const store = fakeStore({ ask: NIGHT });
    const first = show(store);
    fireEvent.click(within(await question()).getByRole("button", { name: "Great" }));
    fireEvent.click(await screen.findByRole("button", { name: "No, that's all" }));
    first.unmount();

    const { container } = show(store);
    await settle();
    expect(store.loadHome).toHaveBeenCalledTimes(2);
    expect(container).toBeEmptyDOMElement();
  });

  it("is not shown twice: after a skip the next visit has no card", async () => {
    const store = fakeStore({ ask: NIGHT });
    const first = show(store);
    fireEvent.click(within(await question()).getByRole("button", { name: "Skip" }));
    await waitFor(() => expect(first.container).toBeEmptyDOMElement());
    first.unmount();

    const { container } = show(store);
    await settle();
    expect(container).toBeEmptyDOMElement();
  });

  it("clears the thanks away when the player comes back to the app", async () => {
    const store = fakeStore({ ask: NIGHT });
    const { container } = show(store);
    fireEvent.click(within(await question()).getByRole("button", { name: "Great" }));
    fireEvent.click(await screen.findByRole("button", { name: "No, that's all" }));
    comeBack();
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("looks again when the player comes back, which is how the app is opened on a phone", async () => {
    const state: Cards = { ask: null };
    const store = fakeStore(state, { loadHome: vi.fn(() => Promise.resolve({ ...state })) });
    const { container } = show(store);
    await settle();
    expect(container).toBeEmptyDOMElement();
    // The night closed while the phone was in a pocket.
    state.ask = NIGHT;
    comeBack();
    expect(await question()).toBeInTheDocument();
  });

  it("keeps the card through a look again while the line is on offer", async () => {
    const store = fakeStore({ ask: NIGHT });
    show(store);
    fireEvent.click(within(await question()).getByRole("button", { name: "Fine" }));
    const line = await screen.findByLabelText("Anything you wish the meetup or the app did?");
    fireEvent.change(line, { target: { value: "More clocks." } });
    // The player looks something up in another app and comes back: nothing is due any more, and
    // the line they were writing is still there.
    comeBack();
    await settle();
    expect(store.loadHome).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText("Anything you wish the meetup or the app did?")).toHaveValue("More clocks.");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(store.addLine).toHaveBeenCalledWith("answer-key", "More clocks."));
  });

  it("says so when an answer does not go through, keeps the card, and takes the next tap", async () => {
    const answer = vi
      .fn<FeedbackStore["answer"]>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce("answer-key");
    vi.spyOn(console, "error").mockImplementation(() => {});
    show(fakeStore({ ask: NIGHT }, { answer }));
    fireEvent.click(within(await question()).getByRole("button", { name: "Great" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That didn't go through. Check your connection and try again.");
    expect(screen.getByRole("button", { name: "Great" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Great" }));
    expect(await screen.findByLabelText("Anything you wish the meetup or the app did?")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says so when the line does not go through, and keeps what was written", async () => {
    const addLine = vi.fn<FeedbackStore["addLine"]>().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce();
    vi.spyOn(console, "error").mockImplementation(() => {});
    show(fakeStore({ ask: NIGHT }, { addLine }));
    fireEvent.click(within(await question()).getByRole("button", { name: "Fine" }));
    fireEvent.change(await screen.findByLabelText("Anything you wish the meetup or the app did?"), { target: { value: "More clocks." } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That didn't go through.");
    expect(screen.getByLabelText("Anything you wish the meetup or the app did?")).toHaveValue("More clocks.");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Thanks. See you at the board.");
  });

  it("goes quietly when the night was answered on another phone first", async () => {
    const store = fakeStore({ ask: NIGHT }, { answer: vi.fn(() => Promise.reject(new TurnTakenError())) });
    const { container } = show(store);
    fireEvent.click(within(await question()).getByRole("button", { name: "Great" }));
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says the button is working while the answer is on its way, and takes no second tap", async () => {
    let arrive: (key: string) => void = () => {};
    const answer = vi.fn<FeedbackStore["answer"]>(() => new Promise((resolve) => (arrive = resolve)));
    show(fakeStore({ ask: NIGHT }, { answer }));
    const card = await question();
    fireEvent.click(within(card).getByRole("button", { name: "Great" }));
    expect(within(card).getByRole("button", { name: "Sending" })).toBeDisabled();
    expect(within(card).getByRole("button", { name: "Not great" })).toBeDisabled();
    expect(within(card).getByRole("button", { name: "Skip" })).toBeDisabled();
    fireEvent.click(within(card).getByRole("button", { name: "Not great" }));
    expect(answer).toHaveBeenCalledTimes(1);
    await act(async () => {
      arrive("answer-key");
      await Promise.resolve();
    });
    expect(await screen.findByLabelText("Anything you wish the meetup or the app did?")).toBeInTheDocument();
  });

  it("is not brought back by a look that set off before the tap", async () => {
    // The player comes back to the app and skips at once: the look that coming back started asked
    // the database before the skip was written, and its answer still names the night.
    let stale: (cards: Cards) => void = () => {};
    const loadHome = vi
      .fn<FeedbackStore["loadHome"]>()
      .mockResolvedValueOnce({ ask: NIGHT })
      .mockImplementationOnce(() => new Promise((resolve) => (stale = resolve)));
    const store = fakeStore({ ask: NIGHT }, { loadHome });
    show(store);
    const card = await question();
    comeBack();
    expect(loadHome).toHaveBeenCalledTimes(2);
    fireEvent.click(within(card).getByRole("button", { name: "Skip" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "How was the meetup?" })).toBeNull());
    await act(async () => {
      stale({ ask: NIGHT });
      await Promise.resolve();
    });
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("takes no tap for its first moment on the screen, so a thumb on its way elsewhere answers nothing", async () => {
    vi.useFakeTimers();
    try {
      const store = fakeStore({ ask: NIGHT });
      show(store, { settleMs: SETTLE_MS });
      await act(() => vi.advanceTimersByTimeAsync(0));
      const great = screen.getByRole("button", { name: "Great" });
      expect(great).toBeDisabled();
      expect(screen.getByRole("button", { name: "Skip" })).toBeDisabled();
      fireEvent.click(great);
      expect(store.answer).not.toHaveBeenCalled();
      await act(() => vi.advanceTimersByTimeAsync(SETTLE_MS));
      expect(great).toBeEnabled();
      expect(screen.getByRole("button", { name: "Skip" })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows nothing when the cards cannot be read: the night below does not wait for them", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = show(fakeStore({ ask: NIGHT }, { loadHome: vi.fn(() => Promise.reject(new Error("offline"))) }));
    await settle();
    expect(container).toBeEmptyDOMElement();
  });

  it("never shows one player's cards to the next person signed in", async () => {
    const cards: Record<string, Cards> = { [ELLIE]: { ask: NIGHT }, "u-sam": { ask: null } };
    const store = fakeStore({ ask: null }, { loadHome: vi.fn((userId: string) => Promise.resolve(cards[userId]!)) });
    const view = show(store);
    await question();
    view.as(sessionOf("u-sam", "Sam Okafor"));
    expect(view.container).toBeEmptyDOMElement();
    await settle();
    expect(store.loadHome).toHaveBeenLastCalledWith("u-sam");
    expect(view.container).toBeEmptyDOMElement();
  });
});

// The club's note, "You said, we did", is gone from the home screen.
describe("the cards without the club's note", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows the question alone, and nothing headed You said, we did", async () => {
    show(fakeStore({ ask: NIGHT }));
    await question();
    expect(screen.queryByRole("region", { name: "You said, we did" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Got it" })).toBeNull();
    expect(screen.getAllByRole("region").map((region) => region.getAttribute("aria-labelledby"))).toEqual(["how-was-tonight"]);
  });

  it("shows nothing at all when there is no night to ask about", async () => {
    const { container } = show(fakeStore({ ask: null }));
    await settle();
    expect(container).toBeEmptyDOMElement();
  });

  it("has no em dashes and no exclamation marks, at any step", async () => {
    const { container } = show(fakeStore({ ask: NIGHT }));
    await question();
    expect(container.textContent).not.toMatch(/[—!]/);
    fireEvent.click(screen.getByRole("button", { name: "Great" }));
    await screen.findByLabelText("Anything you wish the meetup or the app did?");
    expect(container.textContent).not.toMatch(/[—!]/);
    fireEvent.click(screen.getByRole("button", { name: "No, that's all" }));
    expect(container.textContent).not.toMatch(/[—!]/);
  });
});
