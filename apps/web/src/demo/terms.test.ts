// The demo's side of the rules and terms: who has agreed, the first save that
// agrees, and the demo bar standing in for the club raising the version.
import { needsAgreement, TERMS_VERSION, TermsChangedError } from "../terms/terms";
import { demoBackend } from "./demo";
import { PEOPLE } from "./personas";
import { playPastNightsFirst } from "./past-nights-first";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

const demoOn = (storage = fakeStorage()) => ({ ...demoBackend(storage, 0), storage });
const nobodyNew = { displayName: "Rosa Rookie", rating: null, ratingSource: null, ratingHidden: false };

describe("the demo's rules and terms", () => {
  it("has the people from the seed agreed to this version already, so they go straight in", async () => {
    const { source, demo } = demoOn();
    for (const person of ["player", "organizer", "admin"] as const) {
      demo.signInAs(person);
      const session = (await source.load())!;
      expect(session.profile?.termsVersion).toBe(TERMS_VERSION);
      expect(needsAgreement(session.profile!, session.user.id)).toBe(false);
    }
  });

  it("has a newcomer agree in their first save, and keeps the version", async () => {
    const { source, signIn, profiles, demo } = demoOn();
    await signIn!.sendMagicLink("rosa@example.com");
    demo.openEmailLink();
    const { user, profile } = (await source.load())!;
    expect(profile).toMatchObject({ confirmed: false, termsVersion: null });

    await profiles!.save(user.id, nobodyNew, TERMS_VERSION);
    await expect(source.refresh()).resolves.toMatchObject({ profile: { confirmed: true, termsVersion: TERMS_VERSION } });
  });

  it("refuses an agreement to another version, as the database does, and saves nothing", async () => {
    const { source, signIn, profiles, demo } = demoOn();
    await signIn!.sendMagicLink("rosa@example.com");
    demo.openEmailLink();
    const { user } = (await source.load())!;
    await expect(profiles!.save(user.id, nobodyNew, TERMS_VERSION + 1)).rejects.toBeInstanceOf(TermsChangedError);
    await expect(source.refresh()).resolves.toMatchObject({ profile: { confirmed: false, termsVersion: null } });
    await expect(profiles!.agree(user.id, TERMS_VERSION + 1)).rejects.toBeInstanceOf(TermsChangedError);
  });

  it("forgets a newcomer's agreement when the demo makes a new account again", async () => {
    const { source, signIn, profiles, demo } = demoOn();
    await signIn!.sendMagicLink("rosa@example.com");
    demo.openEmailLink();
    await profiles!.save(PEOPLE.new.id, nobodyNew, TERMS_VERSION);
    await signIn!.sendMagicLink("rosa@example.com");
    demo.openEmailLink();
    await expect(source.load()).resolves.toMatchObject({ profile: { confirmed: false, termsVersion: null } });

    await signIn!.signInWithGoogle();
    await profiles!.save(PEOPLE.google.id, { ...nobodyNew, displayName: "Gina Okafor" }, TERMS_VERSION);
    await signIn!.signInWithGoogle();
    await expect(source.load()).resolves.toMatchObject({ profile: { confirmed: false, termsVersion: null } });
  });

  it("asks the viewer again from the demo bar, and lets them agree", async () => {
    const { source, profiles, demo } = demoOn();
    expect(demo.get().canAskAboutTerms).toBe(false); // nobody signed in
    demo.signInAs("player");
    expect(demo.get().canAskAboutTerms).toBe(true);
    const told: unknown[] = [];
    source.subscribe((session) => told.push(session?.profile?.termsVersion));

    demo.askAboutTermsAgain();
    // Told at once, so the screen that asks comes up without a reload.
    expect(told).toEqual([null]);
    const asked = (await source.load())!;
    expect(needsAgreement(asked.profile!, asked.user.id)).toBe(true);
    expect(demo.get().canAskAboutTerms).toBe(false);

    await profiles!.agree(asked.user.id, TERMS_VERSION);
    const back = (await source.refresh())!;
    expect(needsAgreement(back.profile!, back.user.id)).toBe(false);
    expect(demo.get().canAskAboutTerms).toBe(true);
  });

  it("does not offer to ask a newcomer, who agrees on the profile screen", () => {
    const { demo } = demoOn();
    demo.signInAs("new");
    expect(demo.get().canAskAboutTerms).toBe(false);
    demo.askAboutTermsAgain();
    expect(demo.get().canAskAboutTerms).toBe(false);
  });

  it("keeps what was agreed across a reload of the tab", async () => {
    const storage = fakeStorage();
    const first = demoOn(storage);
    first.demo.signInAs("organizer");
    first.demo.askAboutTermsAgain();
    const again = demoOn(storage);
    const session = (await again.source.load())!;
    expect(session.profile?.termsVersion).toBeNull();
  });
});
