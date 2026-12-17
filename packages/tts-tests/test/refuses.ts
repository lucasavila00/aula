// The error of a call that the engine refuses: the engine throws the diagnostic of the WIT result
// as an AulaError, with it as its `diagnostic`. `expect(call).toThrow(refusal(pattern))` checks that its message matches.
import { expect } from "vitest";

export function refusal(pattern: RegExp): unknown {
  return expect.objectContaining({ diagnostic: expect.objectContaining({ message: expect.stringMatching(pattern) }) });
}
