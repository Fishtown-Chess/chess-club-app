import { answered, isIosSafari, offerFor, remember, runningInstalled } from "./install";

// What each browser says it is. Taken from the browsers' own documentation and real phones.
const UA = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  // iPadOS asks for desktop pages, so it says Macintosh: only the touch screen gives it away.
  ipadSafari: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  iphoneFirefox:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/132.0 Mobile/15E148 Safari/605.1.15",
  iphoneInstagram:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101",
  iphoneGoogleApp:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/343.0.695551749 Mobile/15E148 Safari/604.1",
  androidChrome: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  androidFirefox: "Mozilla/5.0 (Android 14; Mobile; rv:132.0) Gecko/132.0 Firefox/132.0",
};

describe("Safari on an iPhone or iPad", () => {
  it("is told apart from the other iOS browsers, whose Share menus differ", () => {
    expect(isIosSafari(UA.iphoneSafari, 5)).toBe(true);
    expect(isIosSafari(UA.ipadSafari, 5)).toBe(true);
    for (const other of [UA.iphoneChrome, UA.iphoneFirefox, UA.iphoneInstagram, UA.iphoneGoogleApp]) expect(isIosSafari(other, 5)).toBe(false);
  });

  it("is not a Mac, which has no touch screen, nor anything on Android", () => {
    expect(isIosSafari(UA.ipadSafari, 0)).toBe(false);
    expect(isIosSafari(UA.androidChrome, 5)).toBe(false);
    expect(isIosSafari(UA.androidFirefox, 5)).toBe(false);
  });
});

describe("what to offer", () => {
  const none = { installed: false, answer: null, promptReady: false, iosSafari: false };

  it("is Chrome's own prompt when the browser has offered one", () => {
    expect(offerFor({ ...none, promptReady: true })).toBe("prompt");
  });

  it("is the two steps in Safari on iOS", () => {
    expect(offerFor({ ...none, iosSafari: true })).toBe("ios-steps");
  });

  it("is nothing in a browser where neither works", () => {
    expect(offerFor(none)).toBeNull();
  });

  it("is nothing once the player has answered, either way, or when the app is already installed", () => {
    for (const answer of ["declined", "done"] as const) expect(offerFor({ ...none, promptReady: true, iosSafari: true, answer })).toBeNull();
    expect(offerFor({ ...none, promptReady: true, iosSafari: true, installed: true })).toBeNull();
  });
});

describe("running from the home screen", () => {
  const win = (standaloneQuery: boolean, standalone?: boolean) =>
    ({ matchMedia: (query: string) => ({ matches: standaloneQuery && query === "(display-mode: standalone)" }), navigator: { standalone } }) as unknown as Window;

  it("is read from the display mode, or from Safari's own flag", () => {
    expect(runningInstalled(win(true))).toBe(true);
    expect(runningInstalled(win(false, true))).toBe(true);
    expect(runningInstalled(win(false))).toBe(false);
  });
});

describe("the answer", () => {
  beforeEach(() => window.localStorage.clear());

  it("is kept on this phone", () => {
    expect(answered()).toBeNull();
    remember("declined");
    expect(answered()).toBe("declined");
    expect(window.localStorage.getItem("fscc-install-offer")).toBe("declined");
  });

  it("ignores anything else found under its name", () => {
    window.localStorage.setItem("fscc-install-offer", "maybe");
    expect(answered()).toBeNull();
  });
});
