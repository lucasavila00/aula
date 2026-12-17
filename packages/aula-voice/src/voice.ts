// The voice of a run (#934). The voice is a setting of each run: `--voice` of the CLI, or the
// player's settings. A project gives only its default (`theme.narration.narrator`), and with none
// the voice is aula-voice. A voice that is not in the table is `voice-unknown` where it was given, and a
// file of the voice that cannot be had is `voice-download`.

import { type ResolvedVideo, isVoice, speaks, type Voice, voices } from "@beff/aula";
import { definedAt, type Host, error, Problems } from "aula-engine";
import type { Capabilities } from "@beff/diy";
import type { Narrator, NarratorCapability } from "./narrator.ts";

/** The voice of the option `--voice <value>`: `voice-unknown` when `value` is not a voice. */
export function voiceArgument(value: string): Voice {
  if (isVoice(value)) return value;
  throw new Problems([
    error(`--voice ${value} is not a voice of aula`, {
      code: "voice-unknown",
      hint: `give one of the voices: ${voices.join(", ")}`,
    }),
  ]);
}

/** The narrator of `voice` for `project` (`capabilities.narrator`), after its files are in the models folder. A file that
 * cannot be had is `voice-download` at the project's AulaVideo call, with the URL and the HTTP
 * status. */
export async function projectNarrator(
  capabilities: Capabilities<NarratorCapability>,
  project: ResolvedVideo,
  voice: Voice,
  host: Host,
): Promise<Narrator> {
  // A voice speaks only its language (#1429, #1438, #1418): `aula/aula` is a voice of every
  // language; each Phonon voice speaks the language of its model.
  if (!speaks(voice, project.language)) {
    throw new Problems([
      error(`--voice ${voice} cannot speak a ${project.language} video`, {
        code: "voice-language",
        hint: `give a voice of ${project.language}: ${voices.filter((each) => speaks(each, project.language)).join(", ")}`,
      }),
    ]);
  }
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
  /** "Use recommended" (null, the default) or the id of the picked voice. */
  picked: Voice | null | undefined;
}

/** The voice that speaks a video whose project recommends `recommended`, with the setting
 * `choice`: the picked voice, else the recommended one. No other voice ever speaks in its place:
 * a page that cannot run a voice, or a voice that fails to load, is an error (#1315). The player
 * keeps a pick for each language and reads only a voice that speaks it (#1528), so a picked voice
 * that does not speak the language of the video (#1429, #1438, #1418) is a bug: it throws. */
export function effectiveVoice(recommended: Voice, choice: VoiceChoice, language: ResolvedVideo["language"]): Voice {
  const picked = choice.picked;
  if (picked == null) return recommended;
  if (!speaks(picked, language)) throw new Error(`the picked voice ${picked} cannot speak a ${language} video`);
  return picked;
}
