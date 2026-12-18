import { act, renderHook } from "@testing-library/react";
import { useAnswer } from "./useAnswer";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("useAnswer", () => {
  it("gives what it started with, then the answer", async () => {
    const one = deferred<number>();
    const ask = () => one.promise;
    const { result } = renderHook(() => useAnswer(ask, 0, "Could not count"));
    expect(result.current).toBe(0);
    await act(() => Promise.resolve().then(() => one.resolve(3)));
    expect(result.current).toBe(3);
  });

  it("asks nothing while there is nothing to ask", () => {
    const { result } = renderHook(() => useAnswer<number>(null, 7, "Could not count"));
    expect(result.current).toBe(7);
  });

  it("keeps the last answer while a new question is out, and drops the answer to one it moved on from", async () => {
    const one = deferred<number>();
    const two = deferred<number>();
    const three = deferred<number>();
    const askOne = () => one.promise;
    const askTwo = () => two.promise;
    const askThree = () => three.promise;
    const { result, rerender } = renderHook(({ ask }) => useAnswer(ask, 0, "Could not count"), { initialProps: { ask: askOne } });
    await act(() => Promise.resolve().then(() => one.resolve(1)));
    rerender({ ask: askTwo });
    expect(result.current).toBe(1);
    rerender({ ask: askThree });
    await act(() => Promise.resolve().then(() => two.resolve(2)));
    expect(result.current).toBe(1);
    await act(() => Promise.resolve().then(() => three.resolve(3)));
    expect(result.current).toBe(3);
  });

  it("asks again when told to", async () => {
    const ask = vi.fn(() => Promise.resolve(5));
    const { rerender } = renderHook(({ again }) => useAnswer(ask, 0, "Could not count", again), { initialProps: { again: 1 } });
    await act(() => Promise.resolve());
    rerender({ again: 2 });
    await act(() => Promise.resolve());
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("says when a question failed, and keeps what it had", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = new Error("offline");
    const ask = () => Promise.reject(failure);
    const { result } = renderHook(() => useAnswer(ask, 4, "Could not count"));
    await act(() => Promise.resolve());
    expect(result.current).toBe(4);
    expect(error).toHaveBeenCalledWith("Could not count", failure);
    error.mockRestore();
  });
});
