// The notes of `aula check` (issue #495): the words whose reading is not clear. A note is not a
// finding: it does not change the result of the check. The author gives each word its reading
// with `pronounce` or in the project lexicon, and then the word has no note.

import { unclearWords, type ScriptCue, type UnclearKind, type UnclearWord } from "@beff/aula-core/text";

/** One word of the narration whose reading is not clear. */
export interface WordNote {
  /** The written word, with no marks around it. */
  word: string;
  /** `ambiguous`: the context decides its reading, and aula's lexicon gives it one reading.
   * `unknown`: no dictionary has it, so eSpeak NG guesses it. `phonemes`: its reading is in
   * phonemes, and the voice of the run reads text (#934): it says the word as written. */
  kind: UnclearKind | "phonemes";
  /** The reading now: words for an ambiguous word, phonemes for an unknown word, the voice for a
   * word with a reading in phonemes. */
  reading: string;
  /** The number of times that the narration has the word. */
  uses: number;
  /** Where the first use is: the heading or the paragraph (`file:line`), or null for the title. */
  place: string | null;
}

/** The unclear words of each cue of a narration script: one list per chapter, one list per cue.
 * `aula check` builds this once with the clock and passes it to `wordNotes`. */
export type ScriptUnclear = readonly (readonly (readonly UnclearWord[])[])[];

/** The unclear words of every cue in `script` for chapters `only` (all when null). One pass over
 * the script: the caller passes the result to `wordNotes` so the notes do not call `unclearWords`
 * again. */
export function scriptUnclear(script: readonly ScriptCue[][], only: readonly number[] | null): UnclearWord[][][] {
  return script.map((cues, index) => {
    if (only !== null && !only.includes(index)) return cues.map(() => []);
    return cues.map((cue) => unclearWords(cue.words));
  });
}

/** The notes of the narration script `script` (`narrationScript`: the cues of each chapter, the
 * title card first), for chapters `only` (all when null): one note for each word, at its first
 * use, in the order of the script. A word with a capital first letter (the start of a sentence)
 * and the same word in lower case are one word, and the note has the form in lower case: that
 * key of the project lexicon matches the two. The script has what the narrator speaks, so the
 * notes are the same in each place that reads the project. Pass `unclear` from `scriptUnclear`
 * (or from the clock) when the caller already has those lists, so this does not call
 * `unclearWords` again. */
export function wordNotes(
  script: readonly ScriptCue[][],
  only: readonly number[] | null,
  unclear: ScriptUnclear | null = null,
): WordNote[] {
  const lists = unclear ?? scriptUnclear(script, only);
  const notes = new Map<string, WordNote>();
  script.forEach((cues, index) => {
    if (only !== null && !only.includes(index)) return;
    cues.forEach((cue, cueIndex) => {
      for (const { word, kind, reading } of lists[index]?.[cueIndex] ?? []) {
        const lower = word.slice(0, 1).toLowerCase() + word.slice(1);
        const key = `${kind} ${lower}`;
        const note = notes.get(key);
        if (note === undefined) notes.set(key, { word, kind, reading, uses: 1, place: cue.place ?? null });
        else {
          note.uses += 1;
          if (word === lower) note.word = word;
        }
      }
    });
  });
  return [...notes.values()];
}

/** misaki's inline form of a word (`[word](/phonemes/)`): its written word. */
const INLINE = /\[([^\]\s]+)\]\(\/[^/]*\/\)/;

/** The notes of a run whose voice `voice` reads text (#934): one for each word with a reading in
 * phonemes (`pronounce` or the project lexicon, with `{ phonemes }`), at its first use. Such a
 * voice cannot speak phonemes: it says the written word. A reading in words (`{ say }`) has no
 * note: the voice says its words. */
export function textVoiceNotes(
  script: readonly ScriptCue[][],
  only: readonly number[] | null,
  voice: string,
): WordNote[] {
  const notes = new Map<string, WordNote>();
  script.forEach((cues, index) => {
    if (only !== null && !only.includes(index)) return;
    for (const cue of cues) {
      cue.words.forEach((spoken, i) => {
        const written = INLINE.exec(spoken)?.[1];
        // A reading in words: `plain` has its words, not the written word.
        if (written === undefined || cue.plain[i] !== spoken.replace(INLINE, written)) return;
        const note = notes.get(written);
        if (note === undefined)
          notes.set(written, { word: written, kind: "phonemes", reading: voice, uses: 1, place: cue.place ?? null });
        else note.uses += 1;
      });
    }
  });
  return [...notes.values()];
}

/** The line of one note in `aula check`. */
export function noteLine(note: WordNote): string {
  const why =
    note.kind === "ambiguous"
      ? `the context decides its reading, and the lexicon says "${note.reading}"`
      : note.kind === "phonemes"
        ? `the voice ${note.reading} reads text: it says the word as written. Give { say: "…" }`
        : `no dictionary has it, and eSpeak NG says /${note.reading}/`;
  const place = note.place ?? "the title";
  const uses = note.uses === 1 ? `1 use, at ${place}` : `${String(note.uses)} uses, the first at ${place}`;
  return `note: ${JSON.stringify(note.word)}: ${why} (${uses})`;
}

/** The line after the notes of `aula check`: how many there are, and what to do. */
export function notesLine(notes: readonly WordNote[]): string {
  const count = notes.length === 1 ? "1 note" : `${String(notes.length)} notes`;
  return `${count}: a note is not an error. Give each word its reading with pronounce or in the project lexicon`;
}
