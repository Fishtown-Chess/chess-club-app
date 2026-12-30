import type { Session } from "../auth/auth";
import { deleteOffer, heldUpWords, leavingHeading, leavingLine, nameMatches, removalDay } from "./account";

const NOW = new Date("2026-12-30T15:00:00Z");
const session = (roles: Session["roles"], suspended?: Session["suspended"]): Pick<Session, "roles" | "suspended"> => ({
  roles,
  ...(suspended ? { suspended } : {}),
});

describe("who is offered Delete my account", () => {
  it("offers a player the button", () => {
    expect(deleteOffer(session(["player"]), NOW)).toBe("button");
  });

  it("tells an organizer and an admin who to ask: they are made a player first", () => {
    expect(deleteOffer(session(["organizer"]), NOW)).toBe("staff");
    expect(deleteOffer(session(["admin"]), NOW)).toBe("staff");
  });

  it("does not offer it while a ban is in force, and does once the ban's date has passed", () => {
    expect(deleteOffer(session(["player"], { until: null }), NOW)).toBe("suspended");
    expect(deleteOffer(session(["player"], { until: "2027-01-05T05:00:00Z" }), NOW)).toBe("suspended");
    expect(deleteOffer(session(["player"], { until: "2026-12-29T05:00:00Z" }), NOW)).toBe("button");
  });
});

describe("the name typed to confirm", () => {
  it("is the name on the account, tidied as a saved name is", () => {
    expect(nameMatches("Ellie Park", "Ellie Park")).toBe(true);
    expect(nameMatches("  Ellie   Park ", "Ellie Park")).toBe(true);
  });

  it("is not another name, a part of it, or the same letters in another case", () => {
    expect(nameMatches("", "Ellie Park")).toBe(false);
    expect(nameMatches("Ellie", "Ellie Park")).toBe(false);
    expect(nameMatches("ellie park", "Ellie Park")).toBe(false);
  });
});

describe("the day an account goes", () => {
  it("is a day on the club's clock, with its year when that is another one", () => {
    // 04:00 UTC on the 29th is still the 28th in New York.
    expect(removalDay("2027-01-29T04:00:00Z", NOW)).toBe("28 January 2027");
    expect(removalDay("2026-12-31T20:00:00Z", NOW)).toBe("31 December");
    expect(leavingHeading("2026-12-31T20:00:00Z", NOW)).toBe("Your account will be deleted on 31 December");
  });
});

describe("what an admin reads about an account on its way out", () => {
  it("says the day it goes", () => {
    expect(leavingLine({ removeAfter: "2026-12-31T20:00:00Z", heldUp: null }, NOW)).toBe("Goes on 31 December");
  });

  it("says why the daily job could not remove it, how often it tried, and that it tries again", () => {
    expect(leavingLine({ removeAfter: "2026-12-28T20:00:00Z", heldUp: { tries: 1, code: "FSC05" } }, NOW)).toBe(
      "Was due on 28 December. Tried once and held up: in a meetup that is still open. It is tried again every day.",
    );
    expect(leavingLine({ removeAfter: "2026-12-28T20:00:00Z", heldUp: { tries: 3, code: "FSC05" } }, NOW)).toContain("Tried 3 times");
  });

  it("has words for each refusal the database gives, and the code for one it does not know", () => {
    expect(heldUpWords("FSC06")).toBe("an organizer or an admin now");
    expect(heldUpWords("FSA01")).toBe("an organizer or an admin now");
    expect(heldUpWords("FSA02")).toBe("suspended");
    expect(heldUpWords("40P01")).toBe("refused by the database (40P01)");
  });
});
