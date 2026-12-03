// Word times from a narrator's phone durations, without a second model.
//
// A narrator reports when it speaks each phone. In context, a phonemizer reads a word
// differently: it joins short words ("from the" is one spoken word) and it changes the sounds at
// word edges ("the" before a vowel). So the spoken words do not match the source words one to
// one. Each source word is read alone, and its phones are aligned to the spoken phones with the
// fewest edits. Each spoken phone then belongs to one source word. Every narrator uses this one
// alignment.

/** One spoken word: its text, its character offset in the text, and its start and end in
 * seconds from the start of the audio. */
export interface WordTime {
  text: string;
  char: number;
  start: number;
  end: number;
}

/** When the narrator speaks one phoneme, in seconds from the start of the audio. */
export interface PhonemeTime {
  phoneme: string;
  start: number;
  end: number;
}

/** A run with no space, where misaki's inline form `[word](/phonemes/)` (a word with no space
 * or square bracket, and phonemes with no `/`, which can have spaces) is a part of the run. */
const WORD = /(?:\[[^\][\s]*\]\(\/[^/]*\/\)|\S)+/g;

/** The source words, separated by whitespace, with their character offsets. misaki's inline
 * form (a `pronounce` word of a `say`) is a part of one word, also when its phonemes have
 * spaces. `words` of crates/aula-engine/src/text.rs has the same rule. */
export function tokens(text: string): { text: string; char: number }[] {
  return [...text.matchAll(WORD)].map((match) => ({ text: match[0], char: match.index }));
}

/** Rounds halves to the even neighbour. */
function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  const rest = value - floor;
  if (rest > 0.5) return floor + 1;
  if (rest < 0.5) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
}

/** Rounds to milliseconds. */
const ms = (seconds: number): number => roundHalfEven(seconds * 1000) / 1000;

/** Each source word of `text` with its start and end. `spoken` is each phone of the speech, in
 * order, with its time. `read[i]` is the phones of source word `i` read alone, with the same
 * phonemizer. Give only the sounds in both: no spaces, marks or stress marks.
 *
 * The phones of the words read alone are aligned to the spoken phones with the fewest edits.
 * A spoken phone that matches or replaces a read phone belongs to the word of that phone. A
 * spoken phone with no read phone belongs to the word before it. A word with no spoken phone (a
 * dash) starts and ends where the word before it ends. */
export function alignWords(
  text: string,
  spoken: readonly PhonemeTime[],
  read: readonly (readonly string[])[],
): WordTime[] {
  const source = tokens(text);
  if (read.length !== source.length) {
    throw new Error(`${String(source.length)} words but ${String(read.length)} readings`);
  }
  const phones: string[] = [];
  const owner: number[] = [];
  read.forEach((word, index) => {
    for (const phone of word) {
      phones.push(phone);
      owner.push(index);
    }
  });
  const n = phones.length;
  const m = spoken.length;
  // cost[i * width + j]: the fewest edits from the first i read phones to the first j spoken.
  const width = m + 1;
  const cost = new Uint32Array((n + 1) * width);
  const at = (i: number, j: number): number => cost[i * width + j] ?? 0;
  const differ = (i: number, j: number): number => (phones[i - 1] === spoken[j - 1]?.phoneme ? 0 : 1);
  for (let i = 0; i <= n; i++) cost[i * width] = i;
  for (let j = 0; j <= m; j++) cost[j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      cost[i * width + j] = Math.min(at(i - 1, j - 1) + differ(i, j), at(i - 1, j) + 1, at(i, j - 1) + 1);
    }
  }
  // Walk back from the end: each spoken phone gets the word of the read phone that it matches
  // or replaces, or of the read phone before the gap that it fills.
  const word = new Int32Array(m).fill(-1);
  let i = n;
  let j = m;
  while (j > 0) {
    const here = at(i, j);
    if (i > 0 && here === at(i - 1, j - 1) + differ(i, j)) {
      word[j - 1] = owner[i - 1] ?? 0;
      i--;
      j--;
    } else if (i > 0 && here === at(i - 1, j) + 1) i--;
    else {
      word[j - 1] = owner[Math.max(i - 1, 0)] ?? 0;
      j--;
    }
  }
  const starts = new Float64Array(source.length).fill(Number.NaN);
  const ends = new Float64Array(source.length).fill(Number.NaN);
  spoken.forEach((phone, k) => {
    const w = word[k] ?? -1;
    if (w < 0) return;
    if (Number.isNaN(starts[w] ?? Number.NaN)) starts[w] = phone.start;
    ends[w] = phone.end;
  });
  let last = 0;
  return source.map((token, w) => {
    const start = starts[w] ?? Number.NaN;
    const end = ends[w] ?? Number.NaN;
    const found = !Number.isNaN(start) && start >= last;
    const time = { text: token.text, char: token.char, start: ms(found ? start : last), end: ms(found ? end : last) };
    if (found) last = end;
    return time;
  });
}
