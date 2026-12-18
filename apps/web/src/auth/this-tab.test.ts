import {
  destination,
  forgetDestination,
  forgetSentEmail,
  insideApp,
  rememberDestination,
  rememberSentEmail,
  SENT_EMAIL_KEPT_MS,
  sentEmail,
} from "./this-tab";

const KEY = "fscc-sign-in-sent";
const ASKED = 1_800_000_000_000;
const sam = { email: "sam@example.com", sentAt: ASKED };

beforeEach(() => window.sessionStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("the email this tab is waiting on", () => {
  it("is nothing until one is asked for", () => {
    expect(sentEmail(ASKED)).toBeNull();
  });

  it("is kept in the tab's storage, so a reload finds it", () => {
    rememberSentEmail(sam);
    expect(sentEmail(ASKED + 90_000)).toEqual(sam);
    // In the tab's storage, not the browser's: another tab does not see it, and closing the tab drops it.
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("is replaced by a newer email", () => {
    rememberSentEmail(sam);
    rememberSentEmail({ email: "sam@example.com", sentAt: ASKED + 60_000 });
    expect(sentEmail(ASKED + 61_000)).toEqual({ email: "sam@example.com", sentAt: ASKED + 60_000 });
  });

  it("is forgotten when asked", () => {
    rememberSentEmail(sam);
    forgetSentEmail();
    expect(sentEmail(ASKED)).toBeNull();
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });

  it("is still there hours later, for the screen to say its code has expired", () => {
    rememberSentEmail(sam);
    expect(sentEmail(ASKED + SENT_EMAIL_KEPT_MS - 1)).toEqual(sam);
  });

  it("is dropped once the evening has passed", () => {
    rememberSentEmail(sam);
    expect(sentEmail(ASKED + SENT_EMAIL_KEPT_MS)).toBeNull();
    // Dropped, not just passed over: a clock put back afterwards does not bring it back.
    expect(sentEmail(ASKED)).toBeNull();
  });

  it("is kept when the clock has slipped back a little, and dropped when it is dated far ahead", () => {
    rememberSentEmail(sam);
    expect(sentEmail(ASKED - 2_000)).toEqual(sam);
    expect(sentEmail(ASKED - SENT_EMAIL_KEPT_MS)).toBeNull();
  });

  it.each([
    ["not JSON", "{"],
    ["JSON of another shape", JSON.stringify({ address: "sam@example.com" })],
    ["no address", JSON.stringify({ email: "", sentAt: ASKED })],
    ["a time that is not a number", JSON.stringify({ email: "sam@example.com", sentAt: "yesterday" })],
    ["null", "null"],
  ])("drops what it cannot read: %s", (_what, kept) => {
    window.sessionStorage.setItem(KEY, kept);
    expect(sentEmail(ASKED)).toBeNull();
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });
});

describe("a browser that refuses storage", () => {
  it("remembers nothing, and says nothing, when writing fails", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    });
    expect(() => rememberSentEmail(sam)).not.toThrow();
    expect(sentEmail(ASKED)).toBeNull();
  });

  it("finds nothing when reading fails", () => {
    rememberSentEmail(sam);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    });
    expect(sentEmail(ASKED)).toBeNull();
  });

  it("does not mind when forgetting fails", () => {
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    });
    expect(() => forgetSentEmail()).not.toThrow();
  });

  it("works with no storage at all", () => {
    // Safari with cookies blocked, and a sandboxed frame, throw on reading the property itself.
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    });
    expect(() => rememberSentEmail(sam)).not.toThrow();
    expect(sentEmail(ASKED)).toBeNull();
    expect(() => forgetSentEmail()).not.toThrow();
    expect(() => rememberDestination("/season")).not.toThrow();
    expect(destination()).toBeNull();
    expect(() => forgetDestination()).not.toThrow();
  });
});

describe("a place inside the app", () => {
  it.each(["/season", "/season/s1", "/nights", "/nights/c0000000-0000-4000-8000-000000000001", "/me", "/organize/nights/n1/edit", "/nights?from=poster", "/a%20b", "/sign-in-sheet"])(
    "is %j",
    (path) => {
      expect(insideApp(path)).toBe(path);
    },
  );

  // Each of these a browser would read as another site, or is no path at all.
  it.each([
    ["two slashes", "//example.com/season"],
    ["a backslash for the second slash", "/\\example.com"],
    ["a backslash further in", "/season\\..\\x"],
    ["a tab a browser would drop", "/\t/example.com"],
    ["a line break a browser would drop", "/\n/example.com"],
    ["a space", "/ /example.com"],
    ["a whole address", "https://example.com/season"],
    ["an address with no scheme", "example.com/season"],
    ["a script", "javascript:alert(1)"],
    ["nothing", ""],
    ["not a string", 42],
    ["null", null],
  ])("is not %s", (_what, path) => {
    expect(insideApp(path)).toBeNull();
  });

  it.each(["/", "/sign-in", "/sign-in?x=1", "/sign-in/again", "/sign-in#top"])("is not somewhere to go on to: %j", (path) => {
    expect(insideApp(path)).toBeNull();
  });
});

describe("where this tab was going when it was sent to sign in", () => {
  const TO = "fscc-sign-in-to";

  it("is nowhere until a page is kept, then that page, until it is forgotten", () => {
    expect(destination()).toBeNull();
    rememberDestination("/season");
    expect(destination()).toBe("/season");
    expect(window.localStorage.getItem(TO)).toBeNull();
    forgetDestination();
    expect(destination()).toBeNull();
    expect(window.sessionStorage.getItem(TO)).toBeNull();
  });

  it("is the latest page of the app the tab was sent away from", () => {
    rememberDestination("/season");
    rememberDestination("/nights/n1");
    expect(destination()).toBe("/nights/n1");
  });

  it("is not replaced by the front door, or by anything that is not a page of the app", () => {
    rememberDestination("/season");
    rememberDestination("/");
    rememberDestination("//example.com");
    rememberDestination("/sign-in");
    expect(destination()).toBe("/season");
  });

  it("is checked again as it is read, whatever the tab's storage holds", () => {
    window.sessionStorage.setItem(TO, "//example.com/season");
    expect(destination()).toBeNull();
    window.sessionStorage.setItem(TO, "/season");
    expect(destination()).toBe("/season");
  });

  it("is nowhere in a browser that refuses to read or write", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    });
    expect(() => rememberDestination("/season")).not.toThrow();
    expect(destination()).toBeNull();
    vi.restoreAllMocks();
    rememberDestination("/season");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    });
    expect(destination()).toBeNull();
  });
});
