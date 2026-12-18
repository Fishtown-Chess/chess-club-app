// A side answer a screen shows next to its own data, such as who is on their first night or who is
// banned. It is asked for on its own, and the screen never waits for it or blanks while it comes.
import { useEffect, useState } from "react";

/**
 * Runs `ask` when the screen opens, again when `ask` changes and again when `again` changes, and
 * gives back the latest answer. Until the first answer comes, and while `ask` is null, it gives
 * `initial` or the last answer it had. While a new question is out, the last answer stays on screen
 * (unlike `useLoaded`, which goes back to loading). An answer to a question it has moved on from is
 * dropped. A failed question logs `failed` with the error and keeps the last answer.
 */
export function useAnswer<T>(ask: (() => Promise<T>) | null, initial: T, failed: string, again?: unknown): T {
  const [answer, setAnswer] = useState<T>(initial);
  useEffect(() => {
    if (!ask) return;
    let live = true;
    ask().then(
      (value) => {
        if (live) setAnswer(value);
      },
      (error: unknown) => console.error(failed, error),
    );
    return () => {
      live = false;
    };
  }, [ask, failed, again]);
  return answer;
}
