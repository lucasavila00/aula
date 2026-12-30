// A failure as a value. A failure that a caller handles is an `Either` that the function that finds it returns, and the
// caller branches on it. `parseJson` and `settled` give one for the two things of JavaScript that only throw: bad JSON and
// a promise that fails.

/** A failure (`Left`) or a value (`Right`): fp-ts's layout, narrowed by `_tag`. */
export type Either<E, A> = { _tag: "Left"; left: E } | { _tag: "Right"; right: A };

/** `text` as JSON, or `Left` with the `SyntaxError` of bad JSON: `JSON.parse` reports bad JSON
 * only by a throw, and this is its one adapter. Any other error goes up. */
export function parseJson(text: string): Either<SyntaxError, unknown> {
  try {
    return { _tag: "Right", right: JSON.parse(text) };
  } catch (error: unknown) {
    if (error instanceof SyntaxError) return { _tag: "Left", left: error };
    throw error;
  }
}

/** `running` as an Either, at once: `Left` with its error. For work that starts before the caller
 * knows if it needs the result (the clock of the cues during the order pass): the failure
 * has a handler from the start, so a result that the caller drops is never an unhandled
 * rejection. A caller that reads the result throws the `Left` again. */
export function settled<T>(running: Promise<T>): Promise<Either<unknown, T>> {
  return running.then(
    (right): Either<unknown, T> => ({ _tag: "Right", right }),
    (left: unknown): Either<unknown, T> => ({ _tag: "Left", left }),
  );
}
