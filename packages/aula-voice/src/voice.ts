// The voice of a run (#934). The voice is a setting of each run: `--voice` of the CLI, or the
// player's settings. A project gives only its default (`theme.narration.narrator`), and with none
// the voice is aula-voice. The site crate checks the voice of a run (`runVoice` of `Site`: `voice-unknown`,
// `voice-language`); a file of the voice that cannot be had is `voice-download`.

import type { ResolvedVideo } from "@beff/aula";
import { definedAt, type Host, error, Problems } from "aula-engine";
import type { Capabilities } from "@beff/diy";
import type { Narrator, NarratorCapability } from "./narrator.ts";

/** The narrator of `voice` for `project` (`capabilities.narrator`), after its files are in the models folder. A file that
 * cannot be had is `voice-download` at the project's AulaVideo call, with the URL and the HTTP
 * status. */
export async function projectNarrator(
  capabilities: Capabilities<NarratorCapability>,
  project: ResolvedVideo,
  voice: string,
  host: Host,
): Promise<Narrator> {
  const files = await capabilities.narrator.files(voice, project.language);
  if (files._tag === "Left") {
    const { url, status, reason } = files.left;
    const frame = definedAt(project, host);
    const named = host.name(frame.file);
    throw new Problems([
      error(`cannot download the voice ${voice}: ${url}: ${reason}`, {
        code: "voice-download",
        ...(named == null ? {} : { location: { file: named, line: frame.line, col: frame.col } }),
        hint:
          status == null
            ? "run the command again; if it fails again, report it"
            : "check the network, and run the command again",
      }),
    ]);
  }
  return capabilities.narrator.of(voice, project.language);
}

/** The player's setting of the voice. */
export interface VoiceChoice {
  /** The live voices of the page, supplied once when opening the build. */
  liveVoices?: readonly string[] | null | undefined;
  preNarrators?: readonly string[] | null | undefined;
  /** "Use initial" (null, the default) or the id of the picked voice. */
  picked: string | null | undefined;
}

/** The voice that speaks a video with initial narrator `initial`, with the setting
 * `choice`: the picked voice, else the initial one. No other voice ever speaks in its place:
 * a page that cannot run a voice, or a voice that fails to load, is an error (#1315). The player
 * keeps a pick for each language and reads only a voice that speaks it (#1528). */
export function effectiveVoice(initial: string, choice: VoiceChoice): string {
  return choice.picked ?? initial;
}
