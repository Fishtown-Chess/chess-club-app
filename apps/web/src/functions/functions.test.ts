import { describeBlocker, describeRoundRobin, describeRoundRobinOffer, FunctionError } from "./functions";

describe("describeBlocker", () => {
  it("says what holds the next round up, in plain words", () => {
    expect(describeBlocker({ kind: "not-open", status: "draft" })).toBe("The meetup is still a draft. Open it first.");
    expect(describeBlocker({ kind: "not-open", status: "closed" })).toBe("The meetup is closed.");
    expect(describeBlocker({ kind: "not-open", status: "cancelled" })).toBe("The meetup is cancelled.");
    expect(describeBlocker({ kind: "not-swiss", format: "ladder" })).toBe(
      "A Ladder meetup is seated, not paired. Seat the quads instead.",
    );
    expect(describeBlocker({ kind: "all-rounds-paired", rounds: 5 })).toBe("All 5 rounds are paired.");
  });

  it("counts the players checked in", () => {
    // Not "0 players are checked in".
    expect(describeBlocker({ kind: "too-few-players", checkedIn: 0 })).toBe("Nobody is checked in yet. Pairing needs at least 2.");
    expect(describeBlocker({ kind: "too-few-players", checkedIn: 1 })).toBe(
      "Only 1 player is checked in. Pairing needs at least 2.",
    );
  });

  it("counts those sitting the round out by request as not playing", () => {
    expect(describeBlocker({ kind: "too-few-players", checkedIn: 3, sittingOut: 2 })).toBe(
      "3 checked in and 2 sitting this round out, so 1 is playing. Pairing needs at least 2. Take a bye back to pair it.",
    );
    expect(describeBlocker({ kind: "too-few-players", checkedIn: 2, sittingOut: 2 })).toBe(
      "2 checked in and 2 sitting this round out, so 0 are playing. Pairing needs at least 2. Take a bye back to pair it.",
    );
    expect(describeBlocker({ kind: "too-few-players", checkedIn: 1, sittingOut: 0 })).toBe("Only 1 player is checked in. Pairing needs at least 2.");
  });

  it("names the boards, one or several", () => {
    expect(describeBlocker({ kind: "unreported", boards: [4] })).toBe("Board 4 has no result yet.");
    expect(describeBlocker({ kind: "unreported", boards: [2, 4] })).toBe("Boards 2 and 4 have no result yet.");
    expect(describeBlocker({ kind: "unreported", boards: [1, 2, 7] })).toBe("Boards 1, 2 and 7 have no result yet.");
    expect(describeBlocker({ kind: "disputed", boards: [3] })).toBe("Board 3 has a disputed result.");
    expect(describeBlocker({ kind: "disputed", boards: [3, 5] })).toBe("Boards 3 and 5 have disputed results.");
    expect(describeBlocker({ kind: "no-show-claim", boards: [6] })).toBe("Board 6 has a no-show claim to settle.");
    expect(describeBlocker({ kind: "no-show-claim", boards: [1, 6] })).toBe(
      "Boards 1 and 6 have no-show claims to settle.",
    );
  });

  // Pairing names a round only when it is an earlier one: a game sent back to no result after later
  // rounds were paired. Players see the latest round on their phones, so the organizer has to set it.
  it("names an earlier round and its boards, and says where to settle them", () => {
    expect(describeBlocker({ kind: "unreported", round: 1, boards: [3] })).toBe(
      "Round 1: board 3 has no result. Set it again under Earlier rounds, below.",
    );
    expect(describeBlocker({ kind: "unreported", round: 2, boards: [1, 3, 4] })).toBe(
      "Round 2: boards 1, 3 and 4 have no result. Set them again under Earlier rounds, below.",
    );
    expect(describeBlocker({ kind: "disputed", round: 1, boards: [2] })).toBe(
      "Round 1: board 2 is disputed. Settle it under Earlier rounds, below.",
    );
    expect(describeBlocker({ kind: "disputed", round: 1, boards: [2, 5] })).toBe(
      "Round 1: boards 2 and 5 are disputed. Settle them under Earlier rounds, below.",
    );
    expect(describeBlocker({ kind: "no-show-claim", round: 3, boards: [6] })).toBe(
      "Round 3: board 6 has a no-show claim. Settle it under Earlier rounds, below.",
    );
    expect(describeBlocker({ kind: "no-show-claim", round: 3, boards: [1, 6] })).toBe(
      "Round 3: boards 1 and 6 have no-show claims. Settle them under Earlier rounds, below.",
    );
  });
});

// A round robin for a small room: what the organizer reads before choosing
// one, and once the night is one.
const NAMES: Record<string, string> = { m: "Marcus Bell", p: "Priya Raman", o: "Owen Fitzgerald", f: "Fay Okafor" };
const nameOf = (id: string) => NAMES[id] ?? "one player";

describe("describeRoundRobinOffer", () => {
  it("says what a round robin means when it fills the night: everyone once, nobody twice, and the catch", () => {
    expect(describeRoundRobinOffer({ state: "offered", players: 6, rounds: 5, bye: null }, 5, nameOf)).toEqual([
      "With 6 here, everyone can play everyone once in 5 rounds, and nobody meets twice.",
      "It needs the same players for the whole meetup. If someone arrives late or leaves, the rounds left are paired as a Swiss.",
    ]);
  });

  it("says who sits out first in an odd room, and that it is a different person every round", () => {
    expect(describeRoundRobinOffer({ state: "offered", players: 5, rounds: 5, bye: "m" }, 5, nameOf)).toEqual([
      "With 5 here, everyone can play everyone once in 5 rounds, and nobody meets twice.",
      "Each round one person sits out with a point, a different one every time. Marcus Bell sits out round 1.",
      "It needs the same players for the whole meetup. If someone arrives late or leaves, the rounds left are paired as a Swiss.",
    ]);
  });

  it("says what happens to the rounds the night has left over, and that the night can be closed instead", () => {
    expect(describeRoundRobinOffer({ state: "offered", players: 4, rounds: 3, bye: null }, 5, nameOf)[1]).toBe(
      "Rounds 4 and 5 are then paired as a Swiss, so they are rematches. Or close the meetup after round 3.",
    );
    expect(describeRoundRobinOffer({ state: "offered", players: 4, rounds: 3, bye: null }, 4, nameOf)[1]).toBe(
      "Round 4 is then paired as a Swiss, so it is a rematch. Or close the meetup after round 3.",
    );
    expect(describeRoundRobinOffer({ state: "offered", players: 4, rounds: 3, bye: null }, 6, nameOf)[1]).toBe(
      "Rounds 4, 5 and 6 are then paired as a Swiss, so they are rematches. Or close the meetup after round 3.",
    );
    // Three players: the bye and the rounds left over, both.
    expect(describeRoundRobinOffer({ state: "offered", players: 3, rounds: 3, bye: "p" }, 5, nameOf)).toEqual([
      "With 3 here, everyone can play everyone once in 3 rounds, and nobody meets twice.",
      "Each round one person sits out with a point, a different one every time. Priya Raman sits out round 1.",
      "Rounds 4 and 5 are then paired as a Swiss, so they are rematches. Or close the meetup after round 3.",
      "It needs the same players for the whole meetup. If someone arrives late or leaves, the rounds left are paired as a Swiss.",
    ]);
  });

  it("says nothing about rounds left over when the night does not say how many it has", () => {
    expect(describeRoundRobinOffer({ state: "offered", players: 4, rounds: 3, bye: null }, null, nameOf)).toHaveLength(2);
  });
});

describe("describeRoundRobin", () => {
  it("has nothing to say without a round robin, with one only on offer, or with no round left to pair", () => {
    expect(describeRoundRobin(null, 2, nameOf)).toBeNull();
    // A server from before the round robin leaves it out.
    expect(describeRoundRobin(undefined, 2, nameOf)).toBeNull();
    expect(describeRoundRobin({ state: "offered", players: 6, rounds: 5, bye: null }, 1, nameOf)).toBeNull();
    expect(describeRoundRobin({ state: "scheduled", players: 6, round: 2, rounds: 5 }, null, nameOf)).toBeNull();
  });

  it("says which round of the schedule is next", () => {
    expect(describeRoundRobin({ state: "scheduled", players: 6, round: 3, rounds: 5 }, 3, nameOf)).toEqual({
      line: "A round robin: everyone plays everyone once. Round 3 of 5 is next.",
      warns: false,
    });
  });

  it("says when everyone has played everyone, and what the next round is then", () => {
    expect(describeRoundRobin({ state: "ended", reason: "complete", rounds: 3 }, 4, nameOf)).toEqual({
      line: "Everyone has played everyone once. Round 4 is paired as a Swiss, so expect rematches.",
      warns: false,
    });
  });

  it("warns before the tap that an arrival or a leaver ends the round robin, and names them", () => {
    expect(describeRoundRobin({ state: "ended", reason: "room-changed", arrived: ["f"], left: [] }, 3, nameOf)).toEqual({
      line: "Fay Okafor has arrived. Paired now, round 3 is a Swiss round, and so is the rest of the meetup.",
      warns: true,
    });
    expect(describeRoundRobin({ state: "ended", reason: "room-changed", arrived: [], left: ["o"] }, 2, nameOf)).toEqual({
      line: "Owen Fitzgerald has left. Paired now, round 2 is a Swiss round, and so is the rest of the meetup. If that's a mistake, put them back in first.",
      warns: true,
    });
    expect(describeRoundRobin({ state: "ended", reason: "room-changed", arrived: ["f", "x"], left: ["o", "m", "p"] }, 4, nameOf)?.line).toBe(
      "Fay Okafor and one player have arrived and Owen Fitzgerald, Marcus Bell and Priya Raman have left. Paired now, round 4 is a Swiss round, and so is the rest of the meetup. If that's a mistake, put them back in first.",
    );
  });

  it("says why a round robin is not offered while someone has asked to sit a round out", () => {
    expect(describeRoundRobin({ state: "not-offered", reason: "bye-requested", requested: ["f"] }, 1, nameOf)).toEqual({
      line: "A round robin would fit this room, but Fay Okafor has asked to sit a round out, and a round robin needs everyone every round. Take the bye back to be offered one.",
      warns: false,
    });
    expect(describeRoundRobin({ state: "not-offered", reason: "bye-requested", requested: ["f", "o"] }, 1, nameOf)?.line).toContain(
      "Fay Okafor and Owen Fitzgerald have asked",
    );
  });

  it("warns before the tap that a requested bye ends the round robin, and names who sits out", () => {
    expect(describeRoundRobin({ state: "ended", reason: "bye-requested", requested: ["o"] }, 3, nameOf)).toEqual({
      line: "Owen Fitzgerald is sitting round 3 out. Paired now, round 3 is a Swiss round, and so is the rest of the meetup. If that's a mistake, take the bye back first.",
      warns: true,
    });
    expect(describeRoundRobin({ state: "ended", reason: "bye-requested", requested: ["o", "f"] }, 2, nameOf)?.line).toMatch(/^Owen Fitzgerald and Fay Okafor are sitting round 2 out\./);
  });

  it("says since when a night that began as a round robin has been paired as a Swiss", () => {
    expect(describeRoundRobin({ state: "ended", reason: "paired-as-swiss", since: 3 }, 4, nameOf)).toEqual({
      line: "This meetup began as a round robin. Since round 3 it is paired as a Swiss.",
      warns: false,
    });
  });
});

describe("FunctionError", () => {
  it("carries the function's code and message", () => {
    const error = new FunctionError("not-staff", "Only an organizer or an admin can do this.");
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("FunctionError");
    expect(error.code).toBe("not-staff");
    expect(error.message).toBe("Only an organizer or an admin can do this.");
  });
});
