// `aula site --narration --narrator-url <url>`: the narration of the voice of aula-cloud in the
// build of a commit on aula-cloud. `--narration` turns the narration on. `--narrator-url` is the
// base URL of the narration service of the host. The build gives the narration service of its
// Worker at <url>: the Container of the build has no Internet, and only the Worker holds the `AI`
// binding of Cloudflare AI.
//
// The narration service is the build API of contract 1 (reference/build.md of @beff/aula-method):
// - `POST <url>/start` with `NarrationStart` (the contract, the version of aula and the language):
//   `NarrationVoice` (the voice id and the voice of the cue keys), or 409 and a one-line refusal.
// - `POST <url>/cues` with `{ cues }`: the hashes of the cues that aula-cloud does not have.
// - `POST <url>/speech` with the text of one sentence: its speech, a WAV file.
// - `PUT <url>/cue/<hash>`: the finished cue (`finished-cue` of the engine).
//
// A cue has the key and the hash of the kept cue times of Node (`cueKeyOf`, `cueHash`,
// `getCueBuildMemoized`), with the voice of the install. Its word times come from the warp of its
// speech against aula-voice's speech of the same cue (warped.ts of aula-voice, ADR 03): no time
// comes from the provider. The player of aula-cloud reads each finished cue by its hash.

import path from "node:path";

import type { Capabilities } from "@beff/diy";
import {
  type NarrationCuesAnswer,
  type NarrationCuesRequest,
  type NarrationStart,
  type NarrationVoice,
  Parsers,
} from "aula-cloud-core";
import { resolveChapters } from "@beff/aula";
import {
  type AssetsCapability,
  type Diagnostic,
  type Either,
  fault,
  getEngineMemoized,
  narrationScript,
  parseJson,
  Problems,
  type RunStorageCapability,
  type ScriptCue,
} from "aula-engine";
import type { HttpCapability, LogCapability } from "aula-engine/capability";
import { cueKeyOf, type NarratorCapability, warpedSpeech } from "aula-voice";
import { getCueBuildMemoized, type FsCapability } from "aula-voice/node";
import { texts } from "aula-video";

import { withRepository } from "./workspace-load.ts";

/** The cues of the voice of aula-cloud that a build makes at the same time. */
const AT_ONCE = 4;

/** What the narration uses. */
type NarrateCapabilities = Capabilities<
  AssetsCapability | FsCapability | HttpCapability | LogCapability | NarratorCapability | RunStorageCapability
>;

/** A cue of a video, with the language of the video and its hash. */
interface CloudCue {
  cue: ScriptCue;
  language: ScriptLanguage;
  hash: string;
}
type ScriptLanguage = Parameters<typeof cueKeyOf>[1];

/** What the narration of a cloud build gave: the build of aula that made the cues, and the hashes
 * of all cues of the site, in the order of the videos. */
export interface CloudNarration {
  readonly cueBuild: string;
  readonly cueHashes: readonly string[];
}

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

/** `POST /start` of the narration service `url`: the voice of the install, or a failed command with
 * the one line of its refusal (409). */
export async function startNarration(
  capabilities: Capabilities<HttpCapability>,
  url: string,
  start: NarrationStart,
): Promise<NarrationVoice> {
  const response = await capabilities.http(`${url.replace(/\/$/, "")}/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(start),
  });
  const body = (await response.text()).trim();
  if (response.status === 409) return fault(body);
  if (!response.ok) return fault(`the start of the narration failed: HTTP ${String(response.status)}: ${body}`);
  const json = parseJson(body);
  const parsed = json._tag === "Left" ? null : Parsers.NarrationVoice.safeParse(json.right);
  if (parsed?.success !== true) return fault("aula-cloud gave no voice at the start of the narration", "report it");
  return parsed.data;
}

/** Makes the finished cue of the voice of aula-cloud `voice` of each cue of each video of the
 * repository in `folder` that the narration service `url` does not have, and sends it there. It
 * gives the build of the cues and all cue hashes. */
export async function narrateCloudCues(
  capabilities: NarrateCapabilities,
  cwd: string,
  folder: string,
  url: string,
  voice: string,
): Promise<CloudNarration> {
  const service = url.replace(/\/$/, "");
  const found = await withRepository(
    capabilities,
    cwd,
    folder,
    true,
    { rules: false, folderLabel: path.relative(cwd, folder) || ".", command: "site" },
    async (built): Promise<Either<Diagnostic[], { build: string; cues: Map<string, CloudCue> }>> => {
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
      return { _tag: "Right", right: { build, cues } };
    },
  );
  if (found._tag === "Left") throw new Problems(found.left);
  const { build, cues } = found.right;
  const request: NarrationCuesRequest = { cues: [...cues.keys()] };
  const asked = await answer(capabilities, "the cues of aula-cloud", `${service}/cues`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  const json = parseJson(await asked.text());
  if (json._tag === "Left") return fault("aula-cloud gave no missing cues", "report it");
  const parsed = Parsers.NarrationCuesAnswer.safeParse(json.right);
  if (!parsed.success) return fault("aula-cloud gave no missing cues", "report it");
  const given: NarrationCuesAnswer = parsed.data;
  const missing = given.missing.map((hash) => cues.get(hash) ?? fault(`aula-cloud asked for no cue ${hash}`));
  const { site, tts } = await getEngineMemoized(capabilities);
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
      const reference = capabilities.narrator.of(site.defaultVoice(language), language);
      const speech = await warpedSpeech(capabilities, cue.words, cue, sound, reference);
      const bytes = tts.finishedCue({
        samples: speech.samples,
        clock: {
          samples: speech.samples.length,
          words: speech.words,
          sentences: speech.sentences,
          sounds: speech.sounds,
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
  capabilities.log.out(`aula site: ${String(missing.length)} new cues of ${String(cues.size)}`);
  return { cueBuild: build, cueHashes: [...cues.keys()] };
}
