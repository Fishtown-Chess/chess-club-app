import { assert } from "@std/assert";
import { FSC } from "../_shared/retry.ts";
import { RETRY_ON } from "./pair.ts";

Deno.test("a player banned while the round was worked out is read again, not a failure", () => {
  assert(RETRY_ON.includes(FSC.PLAYER_BANNED));
  // And the night changing underneath, as before.
  assert(RETRY_ON.includes(FSC.NIGHT_CHANGED));
});
