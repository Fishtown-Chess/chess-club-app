import { assertEquals, assertThrows } from "@std/assert";
import { HttpError } from "../_shared/http.ts";
import { armageddonField } from "./ladder.ts";

const winner = "64000000-0000-4000-8000-000000000001";

Deno.test("the armageddon winners are a list of quads and players, and left out is none", () => {
  assertEquals(armageddonField({}), []);
  assertEquals(armageddonField({ armageddon: [] }), []);
  assertEquals(armageddonField({ armageddon: [{ quad: 2, winner }] }), [{ quad: 2, winner }]);
});

Deno.test("anything else is a 400", () => {
  for (
    const armageddon of [
      { quad: 1, winner },
      [null],
      [[1, winner]],
      [{ quad: 0, winner }],
      [{ quad: 1.5, winner }],
      [{ quad: "1", winner }],
      [{ quad: 1, winner: "someone" }],
      [{ quad: 1 }],
    ]
  ) {
    const error = assertThrows(() => armageddonField({ armageddon }), HttpError);
    assertEquals(error.code, "bad-request");
  }
});
