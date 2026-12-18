// The sign-in code's lifetime and length are set in two places: the Auth server's config.toml and
// the sign-in screen, which tells an expired code from a wrong one by the clock. Keep them agreeing.
import config from "../../../../supabase/config.toml?raw";
import { CODE_LENGTH, CODE_LIFETIME_MS } from "./SignIn";

/** A number setting from config.toml's [auth.email] section. */
function emailSetting(name: string): number {
  const section = config.split(/^\[/m).find((part) => part.startsWith("auth.email]"));
  const value = section?.match(new RegExp(`^${name}\\s*=\\s*(\\d+)`, "m"))?.[1];
  if (value === undefined) throw new Error(`No ${name} under [auth.email] in supabase/config.toml`);
  return Number(value);
}

describe("the sign-in code, as the Auth server is set up", () => {
  it("lasts as long on the screen as otp_expiry says", () => {
    expect(CODE_LIFETIME_MS).toBe(emailSetting("otp_expiry") * 1000);
  });

  it("has as many digits as otp_length says", () => {
    expect(CODE_LENGTH).toBe(emailSetting("otp_length"));
  });
});
