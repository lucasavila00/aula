// Word times from Kokoro's phoneme durations, without a second model: the rules of
// `narration/align.py` in @beff/lonim-cli, which the CLI's narration uses.
//
// Kokoro reports when it speaks each phoneme. Spaces in its phoneme stream separate spoken
// words. Each source word is phonemized alone to count its spoken words ("2023," gives five,
// "$250,000" gives four). Both sequences are walked in order to give each source word a start
// and an end. When context changes the total count, the source words are spread
// proportionally over the spoken words.

/** When Kokoro speaks one phoneme, in seconds from the start of the audio. */
export interface Timing {
  phoneme: string;
  start: number;
  end: number;
}

/** One source word with its spoken start and end, in seconds. */
export interface WordTime {
  text: string;
  /** Its character offset in the text. */
  char: number;
  start: number;
  end: number;
}

/** The source words, separated by whitespace, with their character offsets. */
export function tokens(text: string): { text: string; char: number }[] {
  return [...text.matchAll(/\S+/g)].map((match) => ({ text: match[0], char: match.index }));
}

/** The `[start, end]` seconds of each group of phonemes between spaces. */
export function spokenWords(timings: readonly Timing[]): [number, number][] {
  const words: [number, number][] = [];
  let current: Timing[] = [];
  const close = (): void => {
    const first = current[0];
    const last = current.at(-1);
    if (first && last) words.push([first.start, last.end]);
    current = [];
  };
  for (const timing of timings) {
    if (timing.phoneme === " ") close();
    else current.push(timing);
  }
  close();
  return words;
}

/** Python's `round`: halves go to the even neighbour. */
function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  const rest = value - floor;
  if (rest > 0.5) return floor + 1;
  if (rest < 0.5) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
}

/** Rounds to milliseconds, as align.py does. */
const ms = (seconds: number): number => roundHalfEven(seconds * 1000) / 1000;

/** Each source word of `text` with its spoken start and end. `spokenCounts[i]` is the number
 * of spoken words of source word `i` alone: its phonemes, split on whitespace, with the same
 * phonemizer and language as the synthesis. */
export function wordTimes(text: string, timings: readonly Timing[], spokenCounts: readonly number[]): WordTime[] {
  const source = tokens(text);
  const spoken = spokenWords(timings);
  if (spoken.length === 0) throw new Error("Kokoro returned no phoneme timings");
  if (spokenCounts.length !== source.length) {
    throw new Error(`${String(source.length)} words but ${String(spokenCounts.length)} spoken counts`);
  }
  const total = spokenCounts.reduce((a, b) => a + b, 0);
  const scale = total ? spoken.length / total : 0;
  const last = spoken.length - 1;
  let cumulative = 0;
  return source.map((word, i) => {
    const count = spokenCounts[i] ?? 0;
    const first = Math.min(roundHalfEven(cumulative * scale), last);
    cumulative += count;
    const final = Math.max(Math.min(roundHalfEven(cumulative * scale) - 1, last), first);
    const start = spoken[first]?.[0] ?? 0;
    const end = count === 0 ? start : (spoken[final]?.[1] ?? start);
    return { text: word.text, char: word.char, start: ms(start), end: ms(end) };
  });
}
