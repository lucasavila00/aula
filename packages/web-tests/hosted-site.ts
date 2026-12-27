// The videos of a project as a host has them: the folder of `aula build-cloud`, and the player of `aula player`. The speech of
// a sentence is silence, and each word has the same length: a test knows when each word starts.
//
// The program makes the speech, so the build runs two times: the first one gives the speech of each sentence, which then
// becomes silence in the asset cache, and the second one saves the videos with it.
import { link, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { getEngine } from "aula-engine";
import { ASSET_CACHE, pageEngine } from "aula-engine/test";

import { installedProject } from "../aula-cli/test/copied-fixture.ts";
import { serverVoices, speechWav } from "../aula-cli/test/fixtures/speech-wav.ts";
import { startServer } from "../aula-cli/test/program/server.ts";

/** The folder of `aula build-cloud` in the folder `site` of a host. */
export const videosOf = (site: string): string => join(site, "videos");

/** Runs aula with `args` in the project `project`, with more variables of the environment: null when it succeeds, else the reason. */
type Aula = (
  project: string,
  args: readonly string[],
  env?: Readonly<Record<string, string>> | null | undefined,
) => Promise<string | null | undefined>;

/** Gives the folder `to` each hosted file of the asset cache `from` that it does not have. The sandbox reads no file through a
 * symbolic link to another folder, and a hard link takes no space. */
async function shareHosted(from: string, to: string): Promise<void> {
  await mkdir(join(from, "cdn"), { recursive: true });
  await mkdir(join(to, "cdn"), { recursive: true });
  const has = new Set(await readdir(join(to, "cdn")));
  for (const name of await readdir(join(from, "cdn"))) {
    if (has.has(name)) continue;
    await mkdir(join(to, "cdn", name));
    for (const file of await readdir(join(from, "cdn", name)))
      await link(join(from, "cdn", name, file), join(to, "cdn", name, file));
  }
}

/** Makes the folder `site` of a host with the videos of the project `fixtures` of this repository: a word takes `seconds`. It
 * gives null, or the reason of a failure. */
export async function buildHosted(
  fixtures: string,
  site: string,
  seconds: number,
  aula: Aula,
): Promise<string | null | undefined> {
  const { catalog, site: hosts, tts } = getEngine(await pageEngine());
  await rm(site, { recursive: true, force: true });
  const project = join(site, "project");
  await installedProject(fixtures, project);
  const cache = join(site, "cache");
  await shareHosted(ASSET_CACHE, cache);
  // The speech server of the voices that aula does not speak.
  await using server = await startServer(async (request, response) => {
    response.end(request.url === "/voices" ? serverVoices() : speechWav("a sentence"));
  });
  const options = ["--speech-server", server.url, "--language", "en", "--cloud", hosts.hostedOrigin()];
  const build = async (): Promise<string | null | undefined> => {
    await rm(videosOf(site), { recursive: true, force: true });
    return aula(project, ["build-cloud", videosOf(site), ...options], { AULA_CACHE: cache });
  };
  const failure = await build();
  if (failure != null) return failure;
  await shareHosted(cache, ASSET_CACHE);
  const word = Math.round(catalog.sampleRate * seconds);
  const speech = join(cache, "aula-speech");
  for (const name of await readdir(speech)) {
    const { length } = tts.readSpeech(await readFile(join(speech, name))).words;
    const words = Uint32Array.from({ length }, (_, i) => i * word);
    await writeFile(join(speech, name), tts.speechBytes({ samples: new Float32Array(length * word), words }));
  }
  return (await build()) ?? (await aula(project, ["player", join(site, "aula-npm")]));
}
