// The narrator of a project: the live voice of its language. A file of the voice that cannot be had is
// `voice-download`.

import type { NarrationLanguage, ResolvedVideo } from "@beff/aula";
import { definedAt, type Host, error, isError, type NarrationScript, Problems, type VideoText } from "aula-engine";
import type { Capabilities } from "@beff/diy";
import type { Narrator, NarratorCapability } from "./narrator.ts";

/** The narrator of `project` (`capabilities.narrator`), after its files are in the models folder. A file that
 * cannot be had is `voice-download` at the project's AulaVideo call, with the URL and the HTTP
 * status. */
export async function projectNarrator(
  capabilities: Capabilities<NarratorCapability>,
  project: ResolvedVideo,
  host: Host,
): Promise<Narrator> {
  const files = await capabilities.narrator.files(project.language);
  if (files._tag === "Left") {
    const { url, status, reason } = files.left;
    const frame = definedAt(project, host);
    const named = host.name(frame.file);
    throw new Problems([
      error(`cannot download the voice of ${project.language}: ${url}: ${reason}`, {
        code: "voice-download",
        ...(named == null ? {} : { location: { file: named, line: frame.line, col: frame.col } }),
        hint:
          status == null
            ? "run the command again; if it fails again, report it"
            : "check the network, and run the command again",
      }),
    ]);
  }
  return capabilities.narrator.of(project.language);
}

/** The narration script of the written text `text` of a video in `language`. It throws the errors of the text. */
export async function projectScript(
  capabilities: Capabilities<NarratorCapability>,
  language: NarrationLanguage,
  text: VideoText,
): Promise<NarrationScript> {
  const { cues, lexicon, texts } = await capabilities.narrator.of(language).script(text);
  const errors = [...lexicon, ...texts.flat()].filter(isError);
  if (errors.length > 0) throw new Problems(errors);
  return cues;
}
