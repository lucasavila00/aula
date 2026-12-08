// The voice of a run (#934). The voice is a setting of each run: `--voice` of the CLI, or the
// player's settings. A project gives only its default (`recommendedNarrator`), and with none the
// voice is aula-voice. A voice that is not in the table is `voice-unknown` where it was given, and a
// file of the voice that cannot be had is `voice-download`.

import { DEFAULT_VOICE, isVoice, type ProjectDefinition, type Voice, voices } from "@beff/aula-core";
import { definedAt, type Host } from "@beff/aula-core/run";
import type { Narrator, Narrators } from "@beff/aula-narration";

import { error, Problems } from "./diagnostics.ts";

/** The voice of a run of `project`: `given` (the run's setting), else the project's
 * `recommendedNarrator`. */
export const runVoice = (project: Pick<ProjectDefinition, "recommendedNarrator">, given?: Voice): Voice =>
  given ?? project.recommendedNarrator;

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
 * cannot be had is `voice-download` at the project's defineProject call, with the URL and the HTTP
 * status. */
export async function projectNarrator(
  narrators: Narrators,
  project: ProjectDefinition,
  voice: Voice,
  host: Host,
): Promise<Narrator> {
  const files = await narrators.files(voice);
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
  return narrators.of(voice);
}

/** The player's setting of the voice, and the voices that the page can run. */
export interface VoiceChoice {
  /** "Use recommended" (null, the default) or "Force <voice>". */
  forced: Voice | null;
  /** The voices that this page can run: aula-voice always; another voice only on a page that is
   * cross-origin isolated and that has its files. */
  runnable: readonly Voice[];
  /** The voice of "Use recommended" for each project, when the site gives one (`aula site
   * --voice`); else the project's `recommendedNarrator`. */
  recommended?: Voice | null;
}

/** The voice that speaks a video whose project recommends `recommended`, with the setting
 * `choice`: the forced voice, else the recommended one, and aula-voice when the page cannot run
 * that voice. */
export function effectiveVoice(recommended: Voice, choice: VoiceChoice): Voice {
  const wanted = choice.forced ?? choice.recommended ?? recommended;
  return choice.runnable.includes(wanted) ? wanted : DEFAULT_VOICE;
}
