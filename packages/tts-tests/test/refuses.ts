// The error of a call that the engine refuses: the engine throws the diagnostic of the WIT result
// as an AulaError with the diagnostic's message as its own. `expect(call).toThrow(refusal(pattern))` checks that its message matches.
export function refusal(pattern: RegExp): RegExp {
  return pattern;
}
