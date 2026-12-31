// How the tests of this package draw the chapters of a video, and read its speech.
import type { ResolvedVideo } from "@beff/aula";
import { readChapter, renderChapter } from "@beff/aula/commands";
import type { Capabilities } from "@beff/diy";
import { type RunStorageCapability, stackHost, videoText } from "aula-engine";
import { chapterNarration, type NarratedChapter, narrationScript } from "aula-engine/test";

/** Reads and draws each chapter of `project` with a narration that no narrator made: each cue takes
 * `seconds`, with a word each 0.2 s. `drawn` is called after each chapter. */
export async function drawChapters(
  capabilities: Capabilities<RunStorageCapability>,
  project: ResolvedVideo,
  seconds: number,
  drawn: () => Promise<void> | void,
): Promise<void> {
  for (let index = 1; index <= project.chapters.length; index++) {
    const { value: text } = readChapter(project, index, {});
    if (text == null) throw new Error(`chapter ${String(index)} did not read`);
    const cues = narrationScript(project.language, videoText(project, [text], stackHost(capabilities)))[1] ?? [];
    const spoken = cues.map((cue) => ({
      samples: seconds * 1000,
      words: Array.from(cue.words, (_, i) => i * 200),
    }));
    const narration = chapterNarration(cues, spoken, 1000);
    const { value } = renderChapter(project, index, { narration });
    if (value == null) throw new Error(`chapter ${String(index)} did not draw`);
    await drawn();
  }
}

/** The speech of each cue of `chapter` at its place in its narration (`speechStart`), with
 * silence between: the audio of a chapter with no wait, no clip and no music, at full level. */
export function spokenSamples(chapter: NarratedChapter): Float32Array {
  const samples = new Float32Array(chapter.narration.end);
  for (const [i, cue] of chapter.narration.cues.entries())
    samples.set(chapter.speeches[i]?.samples ?? [], cue.speechStart);
  return samples;
}
