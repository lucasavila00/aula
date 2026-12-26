// How the tests of this package draw the chapters of a video, and read its speech.
import { readChapter, renderChapter, type ResolvedVideo } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import { chapterNarration, type RunStorageCapability, stackHost, videoText } from "aula-engine";
import type { NarratedChapter } from "aula-voice";
import { narrationScript } from "aula-engine/test";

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
    const cues =
      (await narrationScript(project.language, videoText(project, [text], stackHost(capabilities))))[1] ?? [];
    const spoken = cues.map((cue) => ({
      samples: seconds * 1000,
      words: Uint32Array.from(cue.words, (_, i) => i * 200),
    }));
    const narration = chapterNarration(capabilities, cues, spoken, 1000);
    const { value } = renderChapter(project, index, { narration });
    if (value == null) throw new Error(`chapter ${String(index)} did not draw`);
    await drawn();
  }
}

/** The speech of each cue of `chapter` at its place in its narration (`speechStartFrame`), with
 * silence between: the audio of a chapter with no wait, no clip and no music, at full level. */
export function spokenSamples(chapter: NarratedChapter): Float32Array {
  const samples = new Float32Array(chapter.narration.endFrame);
  for (const [i, cue] of chapter.narration.cues.entries())
    samples.set(chapter.speeches[i]?.samples ?? [], cue.speechStartFrame);
  return samples;
}
