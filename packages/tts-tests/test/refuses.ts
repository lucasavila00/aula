// The error of a call that the engine refuses: jco throws the diagnostic of the WIT result as the
// `payload` of the error. `expect(call).toThrow(refusal(pattern))` checks that its message matches.
import { expect } from "vitest";

export function refusal(pattern: RegExp): unknown {
  return expect.objectContaining({ payload: expect.objectContaining({ message: expect.stringMatching(pattern) }) });
}
