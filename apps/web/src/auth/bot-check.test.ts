import { describe, expect, it, vi } from "vitest";
import { BotCheckError, turnstileBotCheck, type Turnstile } from "./bot-check";

/** A stand-in for Turnstile's script: it records what it is asked, and the test answers each check. */
function fakeTurnstile() {
  const calls: string[] = [];
  let options: Parameters<Turnstile["render"]>[1] | null = null;
  const api: Turnstile = {
    render(_container, given) {
      options = given;
      calls.push(`render ${given.sitekey} ${given.execution} ${given.appearance}`);
      return "w1";
    },
    execute: () => void calls.push("execute"),
    reset: (id) => void calls.push(`reset ${id}`),
    remove: (id) => void calls.push(`remove ${id}`),
  };
  return {
    api,
    calls,
    pass: (token: string) => options!.callback(token),
    fail: (code?: string) => options!["error-callback"](code),
  };
}

describe("the bot check on sign-in", () => {
  it("draws the widget in the screen's place, asks it for a token, and answers the one it gives", async () => {
    const turnstile = fakeTurnstile();
    const check = turnstileBotCheck("site-key", () => Promise.resolve(turnstile.api));
    check.slot(document.createElement("div"));
    const token = check.token();
    await vi.waitFor(() => expect(turnstile.calls).toEqual(["render site-key execute interaction-only", "execute"]));
    turnstile.pass("token-1");
    await expect(token).resolves.toBe("token-1");
  });

  it("resets the widget and asks again for the next request: a token is good once", async () => {
    const turnstile = fakeTurnstile();
    const check = turnstileBotCheck("site-key", () => Promise.resolve(turnstile.api));
    check.slot(document.createElement("div"));
    const first = check.token();
    await vi.waitFor(() => expect(turnstile.calls).toHaveLength(2));
    turnstile.pass("token-1");
    await first;
    const second = check.token();
    await vi.waitFor(() => expect(turnstile.calls.slice(2)).toEqual(["reset w1", "execute"]));
    turnstile.pass("token-2");
    await expect(second).resolves.toBe("token-2");
  });

  it("says so when Turnstile turns the check down, with its code", async () => {
    const turnstile = fakeTurnstile();
    const check = turnstileBotCheck("site-key", () => Promise.resolve(turnstile.api));
    check.slot(document.createElement("div"));
    const token = check.token();
    await vi.waitFor(() => expect(turnstile.calls).toHaveLength(2));
    turnstile.fail("110200");
    await expect(token).rejects.toThrow("Turnstile answered 110200");
    await expect(token).rejects.toBeInstanceOf(BotCheckError);
  });

  it("gives up when the check takes too long", async () => {
    const turnstile = fakeTurnstile();
    const check = turnstileBotCheck("site-key", () => Promise.resolve(turnstile.api), 10);
    check.slot(document.createElement("div"));
    await expect(check.token()).rejects.toThrow("it took too long");
  });

  it("says so when the script does not load, or the screen has no place for the widget", async () => {
    const offline = turnstileBotCheck("site-key", () => Promise.reject(new BotCheckError("its script did not load")));
    offline.slot(document.createElement("div"));
    await expect(offline.token()).rejects.toThrow("its script did not load");
    const turnstile = fakeTurnstile();
    const nowhere = turnstileBotCheck("site-key", () => Promise.resolve(turnstile.api));
    await expect(nowhere.token()).rejects.toThrow("the sign-in screen has no place for it");
    expect(turnstile.calls).toEqual([]);
  });

  it("takes the widget away with the place it was drawn in, and draws a new one in the next", async () => {
    const turnstile = fakeTurnstile();
    const check = turnstileBotCheck("site-key", () => Promise.resolve(turnstile.api));
    const form = document.createElement("div");
    check.slot(form);
    const first = check.token();
    await vi.waitFor(() => expect(turnstile.calls).toHaveLength(2));
    turnstile.pass("token-1");
    await first;
    // The form goes and the code step comes, each with its own place.
    check.slot(null);
    expect(turnstile.calls.at(-1)).toBe("remove w1");
    check.slot(document.createElement("div"));
    const second = check.token();
    await vi.waitFor(() => expect(turnstile.calls.slice(-2)).toEqual(["render site-key execute interaction-only", "execute"]));
    turnstile.pass("token-2");
    await expect(second).resolves.toBe("token-2");
  });
});
