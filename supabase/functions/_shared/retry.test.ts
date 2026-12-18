import { assertEquals, assertRejects, assertThrows } from "@std/assert";
import { HttpError } from "./http.ts";
import { ATTEMPTS, booleanAnswer, FSC, retryWhileTheNightMoves, type RpcAnswer } from "./retry.ts";

const refused = (code: string): Promise<RpcAnswer> => Promise.resolve({ data: null, error: { code, message: code } });
const answered = (data: unknown): Promise<RpcAnswer> => Promise.resolve({ data, error: null });
const options = { retryOn: [FSC.NIGHT_CHANGED, FSC.WRONG_NIGHT], busy: "Busy, try again." };

/** Runs `work` with console.error captured, and returns what it logged. */
async function quietly(work: () => Promise<unknown>): Promise<unknown[][]> {
  const logged: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => logged.push(args);
  try {
    await work();
  } finally {
    console.error = original;
  }
  return logged;
}

Deno.test("the first attempt that writes is the answer", async () => {
  let attempts = 0;
  const answer = await retryWhileTheNightMoves(options, async (write) => {
    attempts++;
    const created = await write(
      attempts === 1 ? refused(FSC.NIGHT_CHANGED) : answered({ created: true }),
      booleanAnswer("f", "created"),
    );
    return { created, attempts };
  });
  assertEquals(answer, { created: true, attempts: 2 });
});

Deno.test("a night that keeps moving is busy, and the last refusal is logged", async () => {
  let attempts = 0;
  const logged = await quietly(() =>
    assertRejects(
      () =>
        retryWhileTheNightMoves(options, (write) => {
          attempts++;
          return write(refused(attempts === ATTEMPTS ? FSC.WRONG_NIGHT : FSC.NIGHT_CHANGED), () => null);
        }),
      HttpError,
      "Busy, try again.",
    )
  );
  assertEquals(attempts, ATTEMPTS);
  assertEquals(logged.length, 1);
  assertEquals(logged[0].at(-1), { code: FSC.WRONG_NIGHT, message: FSC.WRONG_NIGHT });
});

Deno.test("a refusal the function does not retry on is thrown as it is, at once", async () => {
  let attempts = 0;
  const error = await assertRejects(() =>
    retryWhileTheNightMoves(options, (write) => {
      attempts++;
      return write(refused(FSC.WRONG_ROUND), () => null);
    })
  );
  assertEquals(error, { code: FSC.WRONG_ROUND, message: FSC.WRONG_ROUND });
  assertEquals(attempts, 1);
});

Deno.test("an error from the checks is not retried", async () => {
  let attempts = 0;
  await assertRejects(
    () =>
      retryWhileTheNightMoves(options, () => {
        attempts++;
        throw new HttpError("cannot-pair", "Not yet.");
      }),
    HttpError,
    "Not yet.",
  );
  assertEquals(attempts, 1);
});

Deno.test("booleanAnswer reads the flag and refuses any other shape", () => {
  const created = booleanAnswer("write_paired_round", "created");
  assertEquals(created({ roundId: "r1", created: false }), false);
  for (const data of [null, true, [], { created: "yes" }, { other: true }]) {
    assertThrows(() => created(data), Error, "write_paired_round() answered");
  }
});
