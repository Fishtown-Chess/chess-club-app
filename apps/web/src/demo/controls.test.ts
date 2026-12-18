import { demoBackend } from "./demo";
import { playPastNightsFirst } from "./past-nights-first";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

describe("the demo's state", () => {
  it("is the same object until something changes, so the demo bar can render from it", () => {
    const { demo } = demoBackend(fakeStorage(), 0);
    const first = demo.get();
    expect(demo.get()).toBe(first);

    demo.signInAs("organizer");
    const second = demo.get();
    expect(second).not.toBe(first);
    expect(second.signedInAs).toBe("organizer");
    expect(demo.get()).toBe(second);
  });

  it("is worked out afresh after the night moves", () => {
    const { demo } = demoBackend(fakeStorage(), 0);
    const before = demo.get();
    demo.setNight("closed");
    expect(demo.get()).not.toBe(before);
    expect(demo.get().night).toBe("closed");
  });
});
