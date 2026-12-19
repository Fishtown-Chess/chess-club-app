// The player's card at a social meetup that keeps finding games:
// one button, one quiet link while the app has just pointed them at a board, and a tap that can be
// undone. What the card says for each seat is find-a-game.test.ts's.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { RoomTapRefusedError, type RoomTap } from "../events/events";
import { FindAGame } from "./FindAGame";
import { AFTER_THIS_GAME, ROOM_MOVED_ON, SAID_ENOUGH, TAP_FAILED, TOO_SOON, UNDO_SECONDS, UNDO_TOO_LATE, UNDONE, type Seat } from "./find-a-game";

const playing: Seat = { kind: "playing", board: 7, gameId: "game-7", colour: "white", opponent: "Sam Okafor", met: null };
const sentToSam: Seat = { ...playing, colour: "black", met: "they-wait" };
const waiting: Seat = { kind: "waiting", board: 4 };

function show(seat: Seat, answer: () => Promise<string | null> = () => Promise.resolve("tap-1")) {
  const roomTap = vi.fn<(eventId: string, tap: RoomTap) => Promise<string | null>>(answer);
  const takeBackTap = vi.fn<(tapId: string) => Promise<void>>(() => Promise.resolve());
  const reload = vi.fn(() => Promise.resolve());
  const view = render(<FindAGame events={{ roomTap, takeBackTap }} eventId="n1" seat={seat} reload={reload} />);
  const again = (next: Seat) => view.rerender(<FindAGame events={{ roomTap, takeBackTap }} eventId="n1" seat={next} reload={reload} />);
  return { roomTap, takeBackTap, reload, again };
}

const card = () => screen.getByRole("status", { name: "Your game" });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
/** A tap, and everything it sets going. */
const tap = async (name: string | RegExp) => {
  fireEvent.click(button(name));
  await act(() => Promise.resolve());
  await act(() => Promise.resolve());
};

describe("the card at a meetup that keeps finding games", () => {
  it("says the board, the colour and the opponent of a game under way, with one button", () => {
    show(playing);
    expect(card()).toHaveTextContent("Your board 7");
    expect(card()).toHaveTextContent("You have White against Sam Okafor.");
    expect(card()).toHaveTextContent(AFTER_THIS_GAME);
    expect(screen.getAllByRole("button").map((each) => each.textContent)).toEqual(["Find me a game"]);
  });

  it("tells someone waiting at a board to wait there, and lets them stop looking", () => {
    show(waiting);
    expect(card()).toHaveTextContent("Your board 4");
    expect(card()).toHaveTextContent("Wait here. The next person who wants a game is sent to you.");
    expect(screen.getAllByRole("button").map((each) => each.textContent)).toEqual(["Stop looking", "Not what you see at board 4?"]);
  });

  it("gives someone next in line no board number", () => {
    show({ kind: "next", ahead: 0 });
    expect(card()).toHaveTextContent("Every board is in use.");
    expect(card()).toHaveTextContent("You're next");
    expect(card()).not.toHaveTextContent("Your board");
    expect(screen.getAllByRole("button").map((each) => each.textContent)).toEqual(["Stop looking"]);
  });

  it("offers someone in no game the one button, as their next move", () => {
    show({ kind: "idle" });
    expect(card()).toHaveTextContent("You're not in a game.");
    expect(button("Find me a game")).toHaveClass("button-primary");
  });

  it("sends the tap with the game it ends, looks at the meetup again, and says what the tap was", async () => {
    const { roomTap, reload } = show(playing);
    await tap("Find me a game");
    expect(roomTap).toHaveBeenCalledExactlyOnceWith("n1", { kind: "find", endingGameId: "game-7" });
    expect(reload).toHaveBeenCalledOnce();
    expect(screen.getByText("Your game with Sam Okafor is over.")).toBeInTheDocument();
    expect(button("Undo")).toBeEnabled();
  });

  it("lets one tap in at a time", async () => {
    let done: (tap: string) => void = () => {};
    const { roomTap } = show({ kind: "idle" }, () => new Promise<string>((resolve) => (done = resolve)));
    fireEvent.click(button("Find me a game"));
    expect(button("Find me a game")).toBeDisabled();
    fireEvent.click(button("Find me a game"));
    expect(roomTap).toHaveBeenCalledOnce();
    await act(() => {
      done("tap-1");
      return Promise.resolve();
    });
    await act(() => Promise.resolve());
    expect(button("Find me a game")).toBeEnabled();
  });

  it("takes a tap back with Undo, and says so", async () => {
    const { takeBackTap, reload } = show({ kind: "idle" });
    await tap("Find me a game");
    await tap("Undo");
    expect(takeBackTap).toHaveBeenCalledExactlyOnceWith("tap-1");
    expect(reload).toHaveBeenCalledTimes(2);
    expect(screen.getByText(UNDONE)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("offers Undo for ten seconds", async () => {
    vi.useFakeTimers();
    try {
      show(waiting);
      await tap("Stop looking");
      expect(screen.getByText("You stopped looking.")).toBeInTheDocument();
      act(() => void vi.advanceTimersByTime(UNDO_SECONDS * 1000 - 1));
      expect(button("Undo")).toBeInTheDocument();
      act(() => void vi.advanceTimersByTime(1));
      expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
      expect(screen.queryByText("You stopped looking.")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says the room changed first when the database refuses a tap, with the meetup read again", async () => {
    const { reload } = show(waiting, () => Promise.reject(new RoomTapRefusedError("FSK05")));
    await tap("Stop looking");
    expect(reload).toHaveBeenCalledOnce();
    expect(screen.getByText(ROOM_MOVED_ON)).toHaveAttribute("role", "status");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(button("Stop looking")).toBeEnabled();
  });

  it("says why when a tap met one of the two limits on one player", async () => {
    show(playing, () => Promise.reject(new RoomTapRefusedError("FSK08")));
    await tap("Find me a game");
    expect(screen.getByText(TOO_SOON)).toHaveAttribute("role", "status");
    expect(screen.queryByText(ROOM_MOVED_ON)).toBeNull();
  });

  it("and of the other limit, a fourth board marked in use", async () => {
    show(waiting, () => Promise.reject(new RoomTapRefusedError("FSK09")));
    await tap("Stop looking");
    expect(screen.getByText(SAID_ENOUGH)).toHaveAttribute("role", "status");
  });

  it("says the same for a tap that changed nothing: the opponent ended the game first and the player is in another", async () => {
    show(playing, () => Promise.resolve(null));
    await tap("Find me a game");
    expect(screen.getByText(ROOM_MOVED_ON)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("says a tap that did not get there failed, and frees the button", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    show({ kind: "idle" }, () => Promise.reject(new Error("offline")));
    await tap("Find me a game");
    expect(screen.getByRole("alert")).toHaveTextContent(TAP_FAILED);
    expect(button("Find me a game")).toBeEnabled();
    quiet.mockRestore();
  });

  it("says when it is too late to undo", async () => {
    const { takeBackTap } = show({ kind: "idle" });
    takeBackTap.mockRejectedValueOnce(new RoomTapRefusedError("FSK05"));
    await tap("Find me a game");
    await tap("Undo");
    expect(screen.getByText(UNDO_TOO_LATE)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(screen.queryByText("You asked for a game.")).toBeNull();
  });

  it("opens what the app thinks is at the board, and sends what the player sees there", async () => {
    const { roomTap } = show(sentToSam);
    fireEvent.click(button("Not what you see at board 7?"));
    const tray = screen.getByRole("dialog", { name: "Board 7" });
    expect(tray).toHaveTextContent("Sam Okafor should be waiting here for you.");
    expect(tray).toHaveTextContent("With nobody here, you wait at board 7. With a game on it, the board is marked in use and you wait for another.");
    expect(within(tray).getByRole("button", { name: "A game is already on here" })).toBeInTheDocument();
    fireEvent.click(within(tray).getByRole("button", { name: "Nobody is here" }));
    await act(() => Promise.resolve());
    await act(() => Promise.resolve());
    expect(roomTap).toHaveBeenCalledExactlyOnceWith("n1", { kind: "say", seen: "nobody" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("You said nobody is here.")).toBeInTheDocument();
    expect(button("Undo")).toBeInTheDocument();
  });

  it("puts the tray away with nothing sent", () => {
    const { roomTap } = show(waiting);
    fireEvent.click(button("Not what you see at board 4?"));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Board 4" })).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(roomTap).not.toHaveBeenCalled();
  });

  it("puts the tray away when the room moves on under it", () => {
    const { again } = show(waiting);
    fireEvent.click(button("Not what you see at board 4?"));
    again({ kind: "idle" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("puts the tray away for good when what it offers changes under the player's thumb", () => {
    const { again } = show(waiting);
    fireEvent.click(button("Not what you see at board 4?"));
    // Someone is sent to the board while the tray is open: its statement and its button would change.
    again({ kind: "playing", board: 4, gameId: "game-4", colour: "white", opponent: "Sam Okafor", met: "they-come" });
    expect(screen.queryByRole("dialog")).toBeNull();
    // Their tap taken back, the player waits there again: the tray does not open by itself.
    again(waiting);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("moves the keyboard to the card once a tap has landed, and to the message when it failed", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const { roomTap } = show({ kind: "idle" });
    await tap("Find me a game");
    expect(card()).toHaveFocus();
    roomTap.mockRejectedValueOnce(new Error("offline"));
    await tap("Find me a game");
    expect(screen.getByRole("alert")).toHaveFocus();
    quiet.mockRestore();
  });
});
