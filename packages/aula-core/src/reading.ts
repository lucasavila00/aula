// `phonemize` of `@beff/aula`: the reading of a text, for a user of the published package. It
// loads the engine and the G2P data on its first call, so it needs no setup (#894). The engine's
// code calls the synchronous `phonemize` of ./text.ts after its own load.
import { initG2p } from "./load.ts";
import type { Lexicon } from "./lexicon.ts";
import { phonemize as phonemizeLoaded } from "./text.ts";

/** The phonemes that the narrator reads for `text`, with the project lexicon `lexicon`
 * (`defineProject({ lexicon })`): the same phonemes as the narration. Test a reading before the
 * narration: `await phonemize("Kokoro")`, or `await phonemize("Felix", { aula: { Felix: { phonemes: "fˈilɪks" } } })`.
 * The first call loads the engine and the G2P data; then each call is fast. */
export async function phonemize(text: string, lexicon: Lexicon = {}): Promise<string> {
  await initG2p();
  return phonemizeLoaded(text, lexicon);
}
