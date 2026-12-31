// The answers of a voice in a worker: it answers the requests in their order, so an answer has no number.

/** The answers that did not come yet. */
export class Answers<T> {
  readonly #waiting: PromiseWithResolvers<T>[] = [];

  /** The answer of the request that the caller sends now. */
  next(): Promise<T> {
    const answer = Promise.withResolvers<T>();
    this.#waiting.push(answer);
    return answer.promise;
  }

  /** The answer of the oldest request. */
  give(value: T): void {
    this.#waiting.shift()?.resolve(value);
  }

  /** The error of the oldest request. */
  refuse(error: Error): void {
    this.#waiting.shift()?.reject(error);
  }

  /** The error of each request with no answer. */
  end(error: Error): void {
    for (const { reject } of this.#waiting.splice(0)) reject(error);
  }
}
