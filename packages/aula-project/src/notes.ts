// The notes of `aula check` (issue #495): the words whose reading is not clear. A note is not a
// finding: it does not change the result of the check. The author gives each word its reading
// with `pronounce` or in the project lexicon, and then the word has no note.

import { unclearWords, type ScriptCue, type UnclearKind } from "@beff/aula-core/text";

/** One word of the narration whose reading is not clear. */
export interface WordNote {
  /** The written word, with no marks around it. */
  word: string;
  /** `ambiguous`: the context decides its reading, and aula's lexicon gives it one reading.
   * `unknown`: no dictionary has it, so eSpeak NG guesses it. */
  kind: UnclearKind;
  /** The reading now: words for an ambiguous word, phonemes for an unknown word. */
  reading: string;
  /** The number of times that the narration has the word. */
  uses: number;
  /** Where the first use is: the heading or the paragraph (`file:line`), or null for the title. */
  place: string | null;
}

/** The notes of the narration script `script` (`narrationScript`: the cues of each chapter, the
 * title card first), for chapters `only` (all when null): one note for each word, at its first
 * use, in the order of the script. A word with a capital first letter (the start of a sentence)
 * and the same word in lower case are one word, and the note has the form in lower case: that
 * key of the project lexicon matches the two. The script has what the narrator speaks, so the
 * notes are the same in each place that reads the project. When `aula check` has already timed
 * the same script, `unclearWords` reuses those phoneme results and does not tag the same strings
 * again. */
export function wordNotes(script: readonly ScriptCue[][], only: readonly number[] | null): WordNote[] {
  const notes = new Map<string, WordNote>();
  script.forEach((cues, index) => {
    if (only !== null && !only.includes(index)) return;
    for (const cue of cues) {
      for (const { word, kind, reading } of unclearWords(cue.words)) {
        const lower = word.slice(0, 1).toLowerCase() + word.slice(1);
        const key = `${kind} ${lower}`;
        const note = notes.get(key);
        if (note === undefined) notes.set(key, { word, kind, reading, uses: 1, place: cue.place ?? null });
        else {
          note.uses += 1;
          if (word === lower) note.word = word;
        }
      }
    }
  });
  return [...notes.values()];
}

/** The line of one note in `aula check`. */
export function noteLine(note: WordNote): string {
  const why =
    note.kind === "ambiguous"
      ? `the context decides its reading, and the lexicon says "${note.reading}"`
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
