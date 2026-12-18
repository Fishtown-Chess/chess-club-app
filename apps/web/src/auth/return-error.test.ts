import { readReturnError } from "./return-error";

describe("readReturnError", () => {
  it("is null on an ordinary page load", () => {
    expect(readReturnError({ search: "", hash: "" })).toBeNull();
    expect(readReturnError({ search: "?tab=ladder", hash: "#top" })).toBeNull();
  });

  it("is null when the link worked and the address carries a session", () => {
    expect(readReturnError({ search: "", hash: "#access_token=abc&refresh_token=def&type=magiclink" })).toBeNull();
  });

  it("recognises a used or expired link, as local Supabase reports it", () => {
    const hash = "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired";
    expect(readReturnError({ search: "", hash })).toBe("link-expired");
  });

  it("reads the query string too", () => {
    expect(readReturnError({ search: "?error=access_denied&error_code=otp_expired", hash: "" })).toBe("link-expired");
  });

  it("calls anything else a failure, such as backing out of Google's consent screen", () => {
    expect(readReturnError({ search: "?error=access_denied&error_description=User+denied+access", hash: "" })).toBe(
      "failed",
    );
    expect(readReturnError({ search: "", hash: "#error=server_error&error_code=unexpected_failure" })).toBe("failed");
  });
});
