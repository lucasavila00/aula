// `aula narrate <url>`: the narration of `cloud/voice` in the build of a commit on aula-cloud. The
// build gives the narration service of its Worker at <url>: the Container of the build has no
// Internet, and only the Worker holds the `AI` binding of Cloudflare AI.
//
// - `GET <url>/voice`: the voice of the cue keys (the model and the voice of the install).
// - `POST <url>/cues` with `{ build, cues }`: the hashes of the cues that aula-cloud does not have.
// - `POST <url>/speech` with the text of one sentence: its speech, a WAV file.
// - `PUT <url>/cue/<hash>`: the finished cue (`finished-cue` of the engine).
//
// A cue has the key and the hash of the kept cue times of Node (`cueKeyOf`, `cueHash`,
// `getCueBuildMemoized`), with the voice of the install. Its word times come from the warp of its
// speech against aula-voice's speech of the same cue (warped.ts of aula-voice, ADR 03): no time
// comes from the provider. The player of aula-cloud reads each finished cue by its hash.

import path from "node:path";

import type { Capabilities } from "@beff/diy";
import { resolveChapters } from "@beff/aula";
import {
  type AssetsCapability,
  type Diagnostic,
  type Either,
  fault,
  getCatalogMemoized,
  getEngineMemoized,
  narrationScript,
  Problems,
  type RunStorageCapability,
  type ScriptCue,
} from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import { cueKeyOf, type NarratorCapability, warpedSpeech } from "aula-voice";
import { getCueBuildMemoized, type FsCapability } from "aula-voice/node";
import { texts } from "aula-video";

import { withRepository } from "./workspace-load.ts";

/** The cues of `cloud/voice` that a build makes at the same time. */
const AT_ONCE = 4;

/** What `aula narrate` uses. */
type NarrateCapabilities = Capabilities<
  | AssetsCapability
  | ClockCapability
  | FsCapability
  | HttpCapability
  | LogCapability
  | NarratorCapability
  | RunStorageCapability
>;

/** A cue of a video, with the language of the video and its hash. */
interface CloudCue {
  cue: ScriptCue;
  language: ScriptLanguage;
  hash: string;
}
type ScriptLanguage = Parameters<typeof cueKeyOf>[1];

/** The answer of the narration service to `what`, or the error of a failed request. */
async function answer(
  capabilities: Capabilities<HttpCapability>,
  what: string,
  url: string,
  init: Parameters<NarrateCapabilities["http"]>[1],
): Promise<Response> {
  const response = await capabilities.http(url, init);
  if (response.ok) return response;
  const body = (await response.text()).trim();
  return fault(
    `${what} failed: HTTP ${String(response.status)}${body === "" ? "" : `: ${body}`}`,
    "fix the cause, and push again",
  );
}

/** `aula narrate`: makes the finished cue of `cloud/voice` of each cue of each video of the
 * repository in `folder` that the narration service `url` does not have, and sends it there. */
export async function narrateCloud(
  capabilities: NarrateCapabilities,
  cwd: string,
  folder: string,
  url: string,
): Promise<boolean> {
  const service = url.replace(/\/$/, "");
  const found = await withRepository(
    capabilities,
    cwd,
    folder,
    true,
    { rules: false, folderLabel: path.relative(cwd, folder) || ".", command: "narrate" },
    async (built): Promise<Either<Diagnostic[], CloudCue[]>> => {
      const voice = (
        await (await answer(capabilities, "the voice of aula-cloud", `${service}/voice`, null)).text()
      ).trim();
      const build = await getCueBuildMemoized(capabilities);
      const { tts } = await getEngineMemoized(capabilities);
      const cues = new Map<string, CloudCue>();
      for (const video of built.workspace.videos) {
        const project = await resolveChapters(video, null);
        for (const chapter of narrationScript(capabilities, project, texts(project, built.host))) {
          for (const cue of chapter) {
            const hash = tts.cueHash(build, cueKeyOf(voice, project.language, cue.words, cue));
            cues.set(hash, { cue, language: project.language, hash });
          }
        }
      }
      const asked = await answer(capabilities, "the cues of aula-cloud", `${service}/cues`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ build, cues: [...cues.keys()] }),
      });
      const missing: unknown = Reflect.get(Object(await asked.json()), "missing");
      if (!Array.isArray(missing)) return fault("aula-cloud gave no missing cues", "report it");
      return {
        _tag: "Right",
        right: missing.map((hash) => cues.get(String(hash)) ?? fault(`aula-cloud asked for no cue ${String(hash)}`)),
      };
    },
  );
  if (found._tag === "Left") throw new Problems(found.left);
  const missing = found.right;
  const { defaultVoice } = await getCatalogMemoized(capabilities);
  const { tts } = await getEngineMemoized(capabilities);
  /** The speech of one sentence, from Cloudflare AI through the service. */
  const sound = async (text: string): Promise<Float32Array> => {
    const spoken = await answer(capabilities, `the speech of "${text}"`, `${service}/speech`, {
      method: "POST",
      headers: { "Content-Type": "text/plain; charset=utf-8" },
      body: text,
    });
    return tts.speechWav(new Uint8Array(await spoken.arrayBuffer()));
  };
  let next = 0;
  let done = 0;
  const work = async (): Promise<void> => {
    for (let at = next++; at < missing.length; at = next++) {
      const { cue, language, hash } = missing[at] ?? fault("no cue");
      const reference = capabilities.narrator.of(defaultVoice, language);
      const speech = await warpedSpeech(capabilities, cue.words, cue, sound, reference);
      const bytes = tts.finishedCue({
        samples: speech.samples,
        clock: {
          samples: speech.samples.length,
          words: speech.words ?? undefined,
          sentences: speech.sentences ?? undefined,
          sounds: speech.sounds ?? undefined,
        },
      });
      await answer(capabilities, `the store of the cue ${hash}`, `${service}/cue/${hash}`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: new Uint8Array(bytes),
      });
      done += 1;
      capabilities.log.progress?.(`narrated ${String(done)}/${String(missing.length)} cues`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, missing.length) }, work));
  capabilities.log.out(`aula narrate: ${String(missing.length)} new cues`);
  return true;
}
