// `aula build --narration <url>` (and `aula narrate <url>`): the narration of the voice of aula-cloud in the build
// of a commit on aula-cloud. The build gives the narration service of its Worker at <url>: the Container of the build has no
// Internet, and only the Worker holds the `AI` binding of Cloudflare AI.
//
// The narration protocol is contract 1 (reference/build.md of @beff/aula-method):
// - `GET <url>/voice`: the voice of the cue keys (the voice id, the model and the speaker of the install).
// - `GET <url>/narrator`: the voice id of the install (the page data of the site names it).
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
import { type NarrationCuesAnswer, type NarrationCuesRequest, Parsers } from "aula-cloud-core";
import { resolveChapters } from "@beff/aula";
import {
  type AssetsCapability,
  type Diagnostic,
  type Either,
  fault,
  getCatalogMemoized,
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

/** What the narration of a cloud build gave: the voice id (`narrator`), the voice of the cue keys,
 * the build of aula that made the cues, the hashes of all cues of the site (in the order of the
 * videos), and the bytes of each finished cue that the build made. */
export interface CloudNarration {
  readonly narrator: string;
  readonly voice: string;
  readonly build: string;
  readonly cues: readonly string[];
  readonly made: ReadonlyMap<string, Uint8Array>;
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

/** `aula narrate`: makes the finished cue of the voice of aula-cloud of each cue of each video of the
 * repository in `folder` that the narration service `url` does not have, and sends it there. It
 * gives the voice id, the voice of the cue keys, the build, all cue hashes and the finished cues
 * that it made. */
export async function narrateCloudCues(
  capabilities: NarrateCapabilities,
  cwd: string,
  folder: string,
  url: string,
): Promise<CloudNarration> {
  const service = url.replace(/\/$/, "");
  const found = await withRepository(
    capabilities,
    cwd,
    folder,
    true,
    { rules: false, folderLabel: path.relative(cwd, folder) || ".", command: "narrate" },
    async (built): Promise<Either<Diagnostic[], { voice: string; build: string; cues: Map<string, CloudCue> }>> => {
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
      return { _tag: "Right", right: { voice, build, cues } };
    },
  );
  if (found._tag === "Left") throw new Problems(found.left);
  const { voice, build, cues } = found.right;
  const request: NarrationCuesRequest = { build, cues: [...cues.keys()] };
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
  const narrator = (
    await (await answer(capabilities, "the narrator of aula-cloud", `${service}/narrator`, null)).text()
  ).trim();
  const missing = given.missing.map((hash) => cues.get(hash) ?? fault(`aula-cloud asked for no cue ${hash}`));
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
  const made = new Map<string, Uint8Array>();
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
          words: speech.words,
          sentences: speech.sentences,
          sounds: speech.sounds,
        },
      });
      made.set(hash, new Uint8Array(bytes));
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
  return { narrator, voice, build, cues: [...cues.keys()], made };
}

/** `aula narrate`: makes the finished cue of the voice of aula-cloud of each cue of each video of the
 * repository in `folder` that the narration service `url` does not have, and sends it there. */
export async function narrateCloud(
  capabilities: NarrateCapabilities,
  cwd: string,
  folder: string,
  url: string,
): Promise<boolean> {
  await narrateCloudCues(capabilities, cwd, folder, url);
  return true;
}
