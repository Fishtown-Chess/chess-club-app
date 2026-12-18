import { forgetReturn, readReturn, rememberReturn } from "./history-return";

describe("where the games were when a night was opened from them", () => {
  afterEach(() => {
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("is remembered for the one history entry, until it is forgotten", () => {
    rememberReturn("k1", { nightId: "e3", top: 412.5 });
    expect(readReturn("k1")).toEqual({ nightId: "e3", top: 412.5 });
    // Another entry, a new visit to the profile, has nothing to go back to.
    expect(readReturn("k2")).toBeNull();
    forgetReturn("k1");
    expect(readReturn("k1")).toBeNull();
  });

  it("takes anything it cannot read for nothing", () => {
    for (const saved of ["not json", "42", '{"nightId":3,"top":10}', '{"nightId":"e3","top":"far"}', "null"]) {
      window.sessionStorage.setItem("fscc:history-return:k1", saved);
      expect(readReturn("k1"), saved).toBeNull();
    }
  });

  it("does without, where the browser keeps nothing", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    expect(() => rememberReturn("k1", { nightId: "e3", top: 10 })).not.toThrow();
    expect(readReturn("k1")).toBeNull();
  });
});
