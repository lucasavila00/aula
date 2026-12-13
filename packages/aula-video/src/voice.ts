// The voice of a run (#934). The voice is a setting of each run: `--voice` of the CLI, or the
// player's settings. A project gives only its default (`theme.narration.narrator`), and with none
// the voice is aula-voice. A voice that is not in the table is `voice-unknown` where it was given, and a
// file of the voice that cannot be had is `voice-download`.

import { isVoice, NARRATORS, type AulaVideo, type Voice, voices } from "@beff/aula-core";
import { definedAt, type Host } from "@beff/aula-core/run";
import type { Narrator, Narrators } from "@beff/aula-narration";

import { error, Problems } from "./diagnostics.ts";

/** The voice of a run of `project`: `given` (the run's setting), else the narrator of the
 * project's theme. */
export const runVoice = (project: Pick<AulaVideo, "theme">, given?: Voice): Voice =>
  given ?? project.theme.narration.narrator;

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

/** The narrator of `voice` for `project`, after its files are in the models folder. A file that
 * cannot be had is `voice-download` at the project's AulaVideo call, with the URL and the HTTP
 * status. */
export async function projectNarrator(
  narrators: Narrators,
  project: AulaVideo,
  voice: Voice,
  host: Host,
): Promise<Narrator> {
  // A voice speaks only its language (#1429): `aula/aula` is a voice of every language; the
  // Phonon voices speak English, so a pt-BR video cannot take one.
  if (project.language === "pt-BR" && NARRATORS[voice].provider === "phonon") {
    throw new Problems([
      error(`--voice ${voice} cannot speak a pt-BR video`, {
        code: "voice-language",
        hint: `give a voice of pt-BR: ${voices.filter((each) => NARRATORS[each].provider === "aula").join(", ")}`,
      }),
    ]);
  }
  const files = await narrators.files(voice, project.language);
  if (files._tag === "Left") {
    const { url, status, reason } = files.left;
    const frame = definedAt(project, host);
    const named = host.name(frame.file);
    throw new Problems([
      error(`cannot download the voice ${voice}: ${url}: ${reason}`, {
        code: "voice-download",
        ...(named === undefined ? {} : { location: { file: named, line: frame.line, col: frame.col } }),
        hint:
          status === null
            ? "run the command again; if it fails again, report it"
            : "check the network, and run the command again",
      }),
    ]);
  }
  return narrators.of(voice, project.language);
}

/** The player's setting of the voice. */
export interface VoiceChoice {
  /** "Use recommended" (null, the default) or the id of the picked voice. */
  picked: Voice | null;
}

/** The voice that speaks a video whose project recommends `recommended`, with the setting
 * `choice`: the picked voice, else the recommended one. No other voice ever speaks in its place:
 * a page that cannot run a voice, or a voice that fails to load, is an error (#1315). A picked
 * Phonon voice cannot speak a pt-BR video (#1429: its voices speak English), so the recommended
 * voice speaks it. */
export function effectiveVoice(recommended: Voice, choice: VoiceChoice, language?: AulaVideo["language"]): Voice {
  const picked = choice.picked;
  if (picked !== undefined && picked !== null && language === "pt-BR" && NARRATORS[picked].provider === "phonon") {
    return recommended;
  }
  return picked ?? recommended;
}
