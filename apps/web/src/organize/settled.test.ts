import { latestSettled, settledBy, settledLine, type Settled, type SettledAuditRow } from "./settled";

const PRIYA = "u-priya";
const MARCUS = "u-marcus";
const names: Record<string, string> = { [PRIYA]: "Priya Raman", [MARCUS]: "Marcus Bell" };
const nameOf = (userId: string) => names[userId] ?? "Someone";

let nextId = 1;
/** An audit row about game g1, as the trigger writes it. */
const gameRow = (at: string, before: Record<string, unknown>, after: Record<string, unknown>, actorId = PRIYA): SettledAuditRow => ({
  id: nextId++,
  at,
  actorId,
  table: "games",
  action: "UPDATE",
  oldValue: { id: "g1", ...before },
  newValue: { id: "g1", ...after },
});
const claimRow = (at: string, status: string, actorId = PRIYA): SettledAuditRow => ({
  id: nextId++,
  at,
  actorId,
  table: "no_show_claims",
  action: "UPDATE",
  oldValue: { id: "c1", game_id: "g1", status: "pending" },
  newValue: { id: "c1", game_id: "g1", status },
});

describe("settledBy", () => {
  it("reads a result an organizer set, a dispute settled or a phone-less table", () => {
    const row = gameRow("2026-11-20T01:42:00Z", { result_status: "flagged", result: "1-0" }, { result_status: "final", result: "1/2-1/2", finalized_by: PRIYA });
    expect(settledBy(row)).toEqual({ gameId: "g1", action: { kind: "result", result: "1/2-1/2" } });
    const pending = gameRow("2026-11-20T01:42:00Z", { result_status: "pending", result: null }, { result_status: "final", result: "1-0", finalized_by: PRIYA });
    expect(settledBy(pending)?.action).toEqual({ kind: "result", result: "1-0" });
  });

  it("reads a correction to a final result, whoever made it final first", () => {
    const row = gameRow("2026-11-20T01:50:00Z", { result_status: "final", result: "1-0", finalized_by: null }, { result_status: "final", result: "0-1", finalized_by: null });
    expect(settledBy(row)?.action).toEqual({ kind: "result", result: "0-1" });
  });

  it("reads a game sent back to no result", () => {
    const row = gameRow("2026-11-20T01:50:00Z", { result_status: "final", result: "1-0" }, { result_status: "pending", result: null });
    expect(settledBy(row)?.action).toEqual({ kind: "reopened" });
  });

  it("reads a player's report put back, waiting or disputed, by the Undo of a result on its row", () => {
    const waiting = gameRow("2026-11-20T01:50:00Z", { result_status: "final", result: "0-1" }, { result_status: "submitted", result: "1-0" });
    const disputed = gameRow("2026-11-20T01:50:00Z", { result_status: "final", result: "1/2-1/2" }, { result_status: "flagged", result: "1-0" });
    expect(settledBy(waiting)).toEqual({ gameId: "g1", action: { kind: "restored" } });
    expect(settledBy(disputed)?.action).toEqual({ kind: "restored" });
  });

  it("reads a claim upheld or rejected", () => {
    expect(settledBy(claimRow("2026-11-20T01:40:00Z", "confirmed"))).toEqual({ gameId: "g1", action: { kind: "claim", upheld: true } });
    expect(settledBy(claimRow("2026-11-20T01:40:00Z", "rejected"))?.action).toEqual({ kind: "claim", upheld: false });
  });

  it("leaves out what is not an organizer settling a game", () => {
    // Pairing or closing made the players' report final: the function writes no finalized_by.
    const finalized = gameRow("2026-11-20T02:00:00Z", { result_status: "submitted", result: "1-0" }, { result_status: "final", result: "1-0", finalized_by: null });
    // A player's account removed: the game changes, its result doesn't.
    const removed = gameRow("2026-11-20T02:00:00Z", { result_status: "final", result: "1-0", white_id: "a" }, { result_status: "final", result: "1-0", white_id: "b" });
    // An organizer reporting their own game, a game paired, a game taken back, a claim made.
    const reported = gameRow("2026-11-20T02:00:00Z", { result_status: "pending" }, { result_status: "submitted", result: "1-0" });
    const paired = { ...gameRow("2026-11-20T02:00:00Z", {}, { result_status: "pending" }), action: "INSERT", oldValue: null };
    const taken = { ...gameRow("2026-11-20T02:00:00Z", { result_status: "pending" }, {}), action: "DELETE", newValue: null };
    const claimed = { ...claimRow("2026-11-20T02:00:00Z", "pending"), action: "INSERT", oldValue: null };
    const pendingStill = gameRow("2026-11-20T02:00:00Z", { result_status: "pending" }, { result_status: "pending" });
    for (const row of [finalized, removed, reported, paired, taken, claimed, pendingStill]) expect(settledBy(row)).toBeNull();
  });
});

describe("latestSettled", () => {
  it("keeps the latest organizer action on each game, with the organizer's name", () => {
    const rows = [
      gameRow("2026-11-20T01:50:00Z", { result_status: "final", result: "1-0" }, { result_status: "final", result: "0-1" }, MARCUS),
      gameRow("2026-11-20T01:42:00Z", { result_status: "flagged", result: "1-0" }, { result_status: "final", result: "1-0", finalized_by: PRIYA }),
      { ...gameRow("2026-11-20T01:45:00Z", { result_status: "pending" }, { result_status: "final", result: "1/2-1/2", finalized_by: PRIYA }), oldValue: { id: "g2", result_status: "pending" }, newValue: { id: "g2", result_status: "final", result: "1/2-1/2", finalized_by: PRIYA } },
    ];
    const latest = latestSettled(rows, nameOf);
    expect(latest.get("g1")).toEqual({ gameId: "g1", action: { kind: "result", result: "0-1" }, by: "Marcus Bell", at: "2026-11-20T01:50:00Z" });
    expect(latest.get("g2")?.by).toBe("Priya Raman");
    expect(latest.size).toBe(2);
  });

  it("says the report is back, not the result it took the place of, once Undo puts it back", () => {
    const rows = [
      gameRow("2026-11-20T01:42:00Z", { result_status: "submitted", result: "1-0" }, { result_status: "final", result: "0-1", finalized_by: PRIYA }),
      gameRow("2026-11-20T01:42:06Z", { result_status: "final", result: "0-1" }, { result_status: "submitted", result: "1-0" }),
    ];
    expect(latestSettled(rows, nameOf).get("g1")?.action).toEqual({ kind: "restored" });
  });

  it("names the claim, not the forfeit the database wrote in the same instant", () => {
    const at = "2026-11-20T01:40:00Z";
    const claim = claimRow(at, "confirmed");
    const forfeit = gameRow(at, { result_status: "pending" }, { result_status: "final", result: "+/-", finalized_by: PRIYA });
    expect(latestSettled([claim, forfeit], nameOf).get("g1")?.action).toEqual({ kind: "claim", upheld: true });
    expect(latestSettled([forfeit, claim], nameOf).get("g1")?.action).toEqual({ kind: "claim", upheld: true });
  });

  it("names the result an organizer set, not the claim the database rejected with it", () => {
    const at = "2026-11-20T01:41:00Z";
    const result = gameRow(at, { result_status: "pending" }, { result_status: "final", result: "0-1", finalized_by: PRIYA });
    const rejected = claimRow(at, "rejected");
    expect(latestSettled([result, rejected], nameOf).get("g1")?.action).toEqual({ kind: "result", result: "0-1" });
    expect(latestSettled([rejected, result], nameOf).get("g1")?.action).toEqual({ kind: "result", result: "0-1" });
    // Rejected by hand and the result set after it is two instants: the result is the later.
    const before = claimRow("2026-11-20T01:40:00Z", "rejected");
    expect(latestSettled([result, before], nameOf).get("g1")?.action).toEqual({ kind: "result", result: "0-1" });
  });

  it("has nothing for a game no organizer settled", () => {
    expect(latestSettled([], nameOf).size).toBe(0);
  });
});

describe("settledLine", () => {
  const NOW = new Date("2026-11-20T02:30:00Z"); // 9:30 PM in Rookwood, Nov 19.
  const settled = (action: Settled["action"], at = "2026-11-20T01:42:00Z"): Settled => ({ gameId: "g1", action, by: "Priya Raman", at });

  it("says what, who and when, in the club's time", () => {
    expect(settledLine(settled({ kind: "result", result: "1/2-1/2" }), NOW)).toBe("Set to ½-½ by Priya Raman at 8:42 PM.");
    expect(settledLine(settled({ kind: "result", result: "+/-" }), NOW)).toBe("Set to 1-0 by forfeit by Priya Raman at 8:42 PM.");
    expect(settledLine(settled({ kind: "claim", upheld: true }, "2026-11-20T01:40:00Z"), NOW)).toBe("Claim upheld by Priya Raman at 8:40 PM.");
    expect(settledLine(settled({ kind: "claim", upheld: false }), NOW)).toBe("Claim rejected by Priya Raman at 8:42 PM.");
    expect(settledLine(settled({ kind: "reopened" }), NOW)).toBe("Sent back to no result by Priya Raman at 8:42 PM.");
    expect(settledLine(settled({ kind: "restored" }), NOW)).toBe("Put back as reported by Priya Raman at 8:42 PM.");
  });

  it("names the day when it wasn't today, as a correction days later", () => {
    const later = new Date("2026-11-23T15:00:00Z");
    expect(settledLine(settled({ kind: "result", result: "0-1" }), later)).toBe("Set to 0-1 by Priya Raman on Thu, Nov 19 at 8:42 PM.");
  });
});
