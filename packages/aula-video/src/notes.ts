// The notes of `aula check` (issue #495): the words whose reading is not clear. A note is not a
// finding: it does not change the result of the check. The author gives each word its reading
// with `pronounce` or in the video lexicon, and then the word has no note.

import {
  DEFAULT_NARRATION_LANGUAGE,
  NARRATION_LANGUAGES,
  type NarrationLanguage,
  type NarrationLanguageInfo,
} from "@beff/aula-core";
import { unclearWords, type ScriptCue, type UnclearKind, type UnclearWord } from "@beff/aula-core/text";

/** One word of the narration whose reading is not clear. */
export interface WordNote {
  /** The written word, with no marks around it. */
  word: string;
  /** `ambiguous`: the context decides its reading, and aula's lexicon gives it one reading.
   * `unknown`: no dictionary has it, so eSpeak NG guesses it. `provider`: it has a reading for
   * one provider of voices, but none for the other (`reading` names it, #1071, #1385): the
   * voices of that provider say the word as written. `missing-data`: the language has no data
   * for the word notes (no ambiguous list, and no dictionary to miss), so `word` is the
   * language and `reading` names what is missing (#1462). */
  kind: UnclearKind | "provider" | "missing-data";
  /** The reading now: words for an ambiguous word, phonemes for an unknown word, the provider
   * with no reading (`aula` or `phonon`) for a `provider` note, and the missing data for a
   * `missing-data` note. */
  reading: string;
  /** The number of times that the narration has the word: for a `missing-data` note, the
   * number of cues of the narration in the scope. */
  uses: number;
  /** Where the first use is: the heading or the paragraph (`file:line`), or null for the title. */
  place: string | null | undefined;
}

/** The unclear words of each cue of a narration script: one list per chapter, one list per cue.
 * `aula check` builds this once with the clock and passes it to `wordNotes`. */
export type ScriptUnclear = readonly (readonly (readonly UnclearWord[])[])[];

/** The unclear words of every cue in `script` for chapters `only` (all when null). One pass over
 * the script: the caller passes the result to `wordNotes` so the notes do not call `unclearWords`
 * again. */
export function scriptUnclear(
  script: readonly ScriptCue[][],
  only: readonly number[] | null | undefined,
): UnclearWord[][][] {
  return script.map((cues, index) => {
    if (only != null && !only.includes(index)) return cues.map(() => []);
    return cues.map((cue) => unclearWords(cue.words));
  });
}

/** The notes of the narration script `script` (`narrationScript`: the cues of each chapter, the
 * title card first), for chapters `only` (all when null): one note for each word, at its first
 * use, in the order of the script. A word with a capital first letter (the start of a sentence)
 * and the same word in lower case are one word, and the note has the form in lower case: that
 * key of the video lexicon matches the two. The script has what the narrator speaks, so the
 * notes are the same in each place that reads the project. Pass `unclear` from `scriptUnclear`
 * (or from the clock) when the caller already has those lists, so this does not call
 * `unclearWords` again. `language` is the narration language: a language with no ambiguous
 * list and no dictionary to miss gets one `missing-data` note naming that (#1462). */
export function wordNotes(
  script: readonly ScriptCue[][],
  only: readonly number[] | null | undefined,
  unclear: ScriptUnclear | null | undefined = null,
  language: NarrationLanguage = DEFAULT_NARRATION_LANGUAGE,
): WordNote[] {
  const lists = unclear ?? scriptUnclear(script, only);
  const notes = new Map<string, WordNote>();
  script.forEach((cues, index) => {
    if (only != null && !only.includes(index)) return;
    cues.forEach((cue, cueIndex) => {
      for (const { word, kind, reading } of lists[index]?.[cueIndex] ?? []) {
        const lower = word.slice(0, 1).toLowerCase() + word.slice(1);
        const key = `${kind} ${lower}`;
        const note = notes.get(key);
        if (note == null) notes.set(key, { word, kind, reading, uses: 1, place: cue.place == null ? null : cue.place });
        else {
          note.uses += 1;
          if (word === lower) note.word = word;
        }
      }
    });
  });
  return [...missingDataNote(script, only, language), ...notes.values()];
}

/** The one missing-data note of a language with no data for the word notes (#1462): no
 * ambiguous list, and no dictionary in its pipe for a word to miss (eSpeak NG reads each word
 * by its rules). One note for the narration in the scope — its `uses` is its cues, its `place`
 * its first cue — naming what is missing, instead of a silent empty list. A language with an
 * ambiguous list (`NARRATION_LANGUAGES[language].ambiguousList`, English today) has the data,
 * so it has no such note. */
function missingDataNote(
  script: readonly ScriptCue[][],
  only: readonly number[] | null | undefined,
  language: NarrationLanguage,
): WordNote[] {
  // A tag with no registry row (only reachable past the type) has no ambiguous list either: it
  // gets the note below, like every language with no data for the word notes.
  const row: NarrationLanguageInfo | null | undefined = NARRATION_LANGUAGES[language];
  if (row?.ambiguousList) return [];
  let uses = 0;
  let place: string | null | undefined;
  for (const [index, cues] of script.entries()) {
    if (only != null && !only.includes(index)) continue;
    for (const cue of cues) {
      if (uses === 0) place = cue.place == null ? null : cue.place;
      uses += 1;
    }
  }
  if (uses === 0) return [];
  return [
    {
      word: language,
      kind: "missing-data",
      reading: "no ambiguous list and no dictionary to miss",
      uses,
      place,
    },
  ];
}

/** misaki's inline form of a word (`[word](/phonemes/)`): its written word. */
const INLINE = /\[([^\]\s]+)\]\(\/[^/]*\/\)/;

/** The marks around a word, and a possessive `'s` at its end. */
const MARKS = /^[^\p{L}\p{N}]+|(?:['’]s)?[^\p{L}\p{N}]*$/gu;

/** The notes of the two providers in each run (#1071, #1385): one for each word that has a
 * reading (`pronounce` or the project lexicon) for one provider, but none for the other, at its
 * first use, naming the provider with no reading. A reading with phonemes and no say (#1132)
 * gets a note for `phonon`, which reads text; a reading with a say and no phonemes for `aula`
 * gets a note for `aula`. The voices of that provider say that word as written. */
export function providerNotes(script: readonly ScriptCue[][], only: readonly number[] | null | undefined): WordNote[] {
  const notes = new Map<string, WordNote>();
  script.forEach((cues, index) => {
    if (only != null && !only.includes(index)) return;
    for (const cue of cues) {
      cue.words.forEach((spoken, i) => {
        const readers = cue.readers[i];
        if (readers == null || !(readers.aula || readers.phonon)) return;
        const word = INLINE.exec(spoken)?.[1] ?? spoken.replace(MARKS, "");
        for (const provider of ["aula", "phonon"] as const) {
          if (readers[provider]) continue;
          const key = `${provider} ${word}`;
          const note = notes.get(key);
          if (note == null)
            notes.set(key, {
              word,
              kind: "provider",
              reading: provider,
              uses: 1,
              place: cue.place == null ? null : cue.place,
            });
          else note.uses += 1;
        }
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
      : note.kind === "provider"
        ? `it has no reading for ${note.reading}, so the voices of ${note.reading} say it as written. Give its reading a say: { say: "…", phonemes: … }`
        : note.kind === "missing-data"
          ? `aula has ${note.reading} for ${note.word}, so a word whose reading the context decides gets no note here`
          : `no dictionary has it, and eSpeak NG says /${note.reading}/`;
  const place = note.place ?? "the title";
  const uses = note.uses === 1 ? `1 use, at ${place}` : `${String(note.uses)} uses, the first at ${place}`;
  return `note: ${JSON.stringify(note.word)}: ${why} (${uses})`;
}

/** The line after the notes of `aula check`: how many there are, and what to do. */
export function notesLine(notes: readonly WordNote[]): string {
  const count = notes.length === 1 ? "1 note" : `${String(notes.length)} notes`;
  return `${count}: a note is not an error. Give each word its reading with pronounce or in the video lexicon`;
}
