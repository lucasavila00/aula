// misaki 0.9.4 `EspeakG2P` with the version left unset. Kokoro uses that for a language other
// than English (`pf_dora` is eSpeak NG `pt-br`). The British path is `phonemize.ts`. This file
// does not call eSpeak: it maps the raw line eSpeak writes.

/** The tie map, in the order of Python `sorted(items())` (code points, not the longest first).
 * Version `2.0` adds nasal letters. That version is not this map: a nasal vowel stays. */
const E2M: readonly (readonly [string, string])[] = [
  ["a^ɪ", "I"],
  ["a^ʊ", "W"],
  ["d^z", "ʣ"],
  ["d^ʒ", "ʤ"],
  ["e^ɪ", "A"],
  ["o^ʊ", "O"],
  ["s^s", "S"],
  ["t^s", "ʦ"],
  ["t^ʃ", "ʧ"],
  ["ə^ʊ", "Q"],
  ["ɔ^ɪ", "Y"],
];

const CURLY_OPEN = "\u201C";
const CURLY_CLOSE = "\u201D";

/** The text misaki sends to eSpeak: «» become curly quotes, then () become «». */
export function prepareEspeakText(text: string): string {
  return text.replaceAll("«", CURLY_OPEN).replaceAll("»", CURLY_CLOSE).replaceAll("(", "«").replaceAll(")", "»");
}

/** The phoneme string misaki keeps, from eSpeak's raw line. Ties become Kokoro's letters, then
 * `^` and `-` go. «» in the line become parentheses again. */
export function mapEspeakG2p(raw: string): string {
  let phonemes = raw.trim();
  for (const [old, next] of E2M) phonemes = phonemes.replaceAll(old, next);
  return phonemes.replaceAll("^", "").replaceAll("-", "").replaceAll("«", "(").replaceAll("»", ")");
}
