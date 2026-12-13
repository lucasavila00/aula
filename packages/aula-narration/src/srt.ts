// Subtitle blocks for SRT export and for the web player: the written words of a delayed chapter
// narration, grouped into short lines, with times on the picture clock.

import {
  type Narration,
  type NarrationCue,
  type NarrationWait,
  type NarrationWord,
  words as wordsOf,
} from "@beff/aula-core/text";
import { pick } from "@beff/aula-core/pick";

/** One subtitle block for SRT and for the web player. */
export interface Subtitle {
  /** Seconds from the start of the chapter or of the whole video. */
  start: number;
  end: number;
  /** One or two lines, joined with a newline. */
  text: string;
  /** Each written word of the block, in order, with the start of its speech, in the same seconds
   * as `start`. SRT ignores them; the web player marks the word that is spoken (#1198). */
  words: { text: string; start: number }[];
}

/** The greatest characters of one SRT line. */
const LINE = 42;

/** True when `word` ends a sentence: `.`, `?` or `!`, with optional closing quotes or brackets. */
const sentenceEnd = (word: string): boolean => /[.?!]["')\]]*$/u.test(word);

/** True when `word` is a soft break for a length split: `,`, `;` or `:`, with optional closers. */
const softBreak = (word: string): boolean => /[,;:]["')\]]*$/u.test(word);

/** The plain length of `words` joined with spaces. */
const plainLength = (words: readonly string[]): number =>
  words.length === 0 ? 0 : words.reduce((sum, w) => sum + w.length, 0) + (words.length - 1);

/** True when `words` fit on one line of `LINE` characters, or on two such lines. */
function fits(words: readonly string[]): boolean {
  if (plainLength(words) <= LINE) return true;
  for (let i = 1; i < words.length; i++) {
    if (plainLength(words.slice(0, i)) <= LINE && plainLength(words.slice(i)) <= LINE) return true;
  }
  return false;
}

/** `words` as one or two lines of at most `LINE` characters. Prefers a break after `,`, `;` or `:`. */
function wrapLines(words: readonly string[]): string {
  if (words.length === 0) return "";
  if (plainLength(words) <= LINE) return words.join(" ");
  let soft = -1;
  let any = -1;
  for (let i = 1; i < words.length; i++) {
    if (plainLength(words.slice(0, i)) > LINE || plainLength(words.slice(i)) > LINE) continue;
    if (softBreak(words[i - 1] ?? "")) soft = i;
    else if (any < 0) any = i;
  }
  const at = soft > 0 ? soft : any;
  if (at > 0) return `${words.slice(0, at).join(" ")}\n${words.slice(at).join(" ")}`;
  let i = 1;
  while (i < words.length && plainLength(words.slice(0, i + 1)) <= LINE) i += 1;
  return `${words.slice(0, i).join(" ")}\n${words.slice(i).join(" ")}`;
}

/** One spoken word with its start and end in seconds on the narration clock. */
interface TimedWord {
  text: string;
  start: number;
  end: number;
}

/** The timed words of one cue: word end is the next word's start, or the cue `endFrame`. */
function timedWords(cue: NarrationCue, sampleRate: number): TimedWord[] {
  if (cue.words.length === 0 || sampleRate <= 0) return [];
  return cue.words.map((word: NarrationWord, i) => {
    const next = cue.words[i + 1];
    const endFrame = next?.startFrame ?? cue.endFrame;
    return {
      text: word.text,
      start: word.startFrame / sampleRate,
      end: endFrame / sampleRate,
    };
  });
}

/** The words of one cue, grouped into caption blocks on their text only: a block ends at a
 * sentence end, and before a word that would not fit on two lines (at the last soft break when
 * there is one). The same grouping gives the timed blocks (`subtitlesOf`) and the text before any
 * speech (`captionTexts`). */
function groupWords<T extends { text: string }>(words: readonly T[]): T[][] {
  const blocks: T[][] = [];
  let current: T[] = [];
  const flush = (): void => {
    if (current.length === 0) return;
    blocks.push(current);
    current = [];
  };
  for (const word of words) {
    if (current.length > 0 && sentenceEnd(current[current.length - 1]?.text ?? "")) {
      flush();
    } else if (current.length > 0 && !fits([...current.map((w) => w.text), word.text])) {
      let soft = -1;
      for (let i = 0; i < current.length; i++) {
        if (softBreak(current[i]?.text ?? "")) soft = i;
      }
      if (soft >= 0 && soft < current.length - 1) {
        const kept = current.slice(0, soft + 1);
        const rest = current.slice(soft + 1);
        blocks.push(kept);
        current = rest;
        if (!fits([...current.map((w) => w.text), word.text])) flush();
      } else {
        flush();
      }
    }
    current.push(word);
  }
  flush();
  return blocks;
}

/** The subtitle blocks of one cue's timed words. */
function cueSubtitles(words: readonly TimedWord[]): Subtitle[] {
  return groupWords(words).map((block) => ({
    start: block[0]?.start ?? 0,
    end: block[block.length - 1]?.end ?? 0,
    text: wrapLines(block.map((w) => w.text)),
    words: block.map((w) => pick(w, ["text", "start"])),
  }));
}

/** The text of one caption block, with no times: the text and the words of a `Subtitle`. */
export interface CaptionText {
  /** One or two lines, joined with a newline. */
  text: string;
  words: string[];
}

/** The caption blocks of `cues` from their text only, before any speech: the same text and words
 * as `subtitlesOf` of a narration of the same cues. The written words of a narrated cue are the
 * words of its text. */
export function captionTexts(cues: readonly { text: string }[]): CaptionText[] {
  return cues.flatMap((cue) =>
    groupWords(wordsOf(cue.text).map((text) => ({ text }))).map((block) => {
      const texts = block.map((w) => w.text);
      return { text: wrapLines(texts), words: texts };
    }),
  );
}

/** Ends each earlier block 1 ms before the next start when two blocks would overlap. */
function withoutOverlap(subs: readonly Subtitle[]): Subtitle[] {
  const out = subs.map((s) => ({ ...s }));
  for (let i = 0; i < out.length - 1; i++) {
    const next = out[i + 1];
    const current = out[i];
    if (!current || !next) continue;
    if (current.end > next.start) current.end = Math.max(current.start, next.start - 0.001);
  }
  return out;
}

/** Subtitle blocks of one chapter narration (waits already applied). */
export function subtitlesOf(narration: Narration): Subtitle[] {
  const rate = narration.sampleRate;
  const blocks = narration.cues.flatMap((cue) => cueSubtitles(timedWords(cue, rate)));
  return withoutOverlap(blocks);
}

/** The narration with silence in it: each wait is `samples` of silence before audio sample
 * `sample`. Each time at or after a wait comes later by it. Same rule as the engine's
 * `Narration::delayed` (`Chapter::narration()`). */
export function delayNarration(narration: Narration, waits: readonly NarrationWait[]): Narration {
  if (waits.length === 0) return narration;
  const shift = (at: number): number =>
    at + waits.reduce((sum, wait) => sum + (wait.sample <= at ? wait.samples : 0), 0);
  return {
    sampleRate: narration.sampleRate,
    endFrame: shift(narration.endFrame),
    cues: narration.cues.map((cue) => ({
      text: cue.text,
      startFrame: shift(cue.startFrame),
      speechStartFrame: shift(cue.speechStartFrame),
      endFrame: shift(cue.endFrame),
      words: cue.words.map((word) => ({ text: word.text, startFrame: shift(word.startFrame) })),
      sentences: cue.sentences.map((sentence) => ({ word: sentence.word, startFrame: shift(sentence.startFrame) })),
    })),
  };
}

/** Digits of `n` with leading zeros to `width`. */
const pad = (n: number, width: number): string => String(n).padStart(width, "0");

/** `HH:MM:SS,mmm` with floor to the millisecond. */
export function formatSrtTime(seconds: number): string {
  const msTotal = Math.max(0, Math.floor(seconds * 1000));
  const ms = msTotal % 1000;
  const totalSeconds = Math.floor(msTotal / 1000);
  const s = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const m = totalMinutes % 60;
  const h = Math.floor(totalMinutes / 60);
  return `${pad(h, 2)}:${pad(m, 2)}:${pad(s, 2)},${pad(ms, 3)}`;
}

/** SRT file body (UTF-8), with no BOM. */
export function srtText(subs: readonly Subtitle[]): string {
  if (subs.length === 0) return "";
  return (
    subs
      .map((sub, i) => `${String(i + 1)}\n${formatSrtTime(sub.start)} --> ${formatSrtTime(sub.end)}\n${sub.text}\n`)
      .join("\n") + "\n"
  );
}

/** The ISO 639-2 code of each primary language subtag of BCP 47. ffmpeg writes the
 * bibliographic code (`fre`, `ger`, `chi`) in an MP4, so the table has that code. */
const ISO_639_2: Readonly<Record<string, string>> = {
  de: "ger",
  en: "eng",
  es: "spa",
  fr: "fre",
  hi: "hin",
  it: "ita",
  ja: "jpn",
  pt: "por",
  zh: "chi",
};

/** The ISO 639-2 code (three letters, as an MP4 track needs) of the BCP 47 tag `tag`: `en-GB` is
 * `eng`. A tag whose language is not in the table is an error, not `und`. */
export function iso639Code(tag: string): string {
  const code = ISO_639_2[tag.split("-")[0]?.toLowerCase() ?? ""];
  if (code == null) throw new Error(`No ISO 639-2 code for the language tag ${JSON.stringify(tag)}`);
  return code;
}
