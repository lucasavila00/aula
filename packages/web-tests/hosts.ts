// The files that the page loads from aula's hosts on a site with no copy (#956): aula-voice's
// weight files (the hosts of the engine's catalog), the stems and the Phonon files. The web tests
// never download from the internet (#1530): each site of the tests is built with
// `aula build --copy-cdn` (build-sites.ts), so it serves them from its own `aula-cdn/`. The build fills the asset cache with the product's
// download, and the page loads each file with its own code.

import type { Capabilities } from "@beff/diy";
import {
  importTex,
  catalogLanguage,
  catalogVoice,
  getEngine,
  type PinnedFile,
  memoryStorage,
  type RunStorageCapability,
} from "aula-engine";
import { diskFiles } from "aula-engine/test";
import { videoRun } from "../aula/src/run-engine.ts";

/** Where a site with copies serves `file`, from the site root: `aula-cdn/<key>`. */
async function siteUrlOf(capabilities: Capabilities<RunStorageCapability>, file: PinnedFile): Promise<string> {
  const [hosted] = getEngine(capabilities).site.hostedFiles([file], null);
  if (hosted == null) throw new Error(`no place for ${file.name}`);
  return `aula-cdn/${hosted.key}`;
}

const bag = {
  runStorage: memoryStorage(),
  assets: {
    ...diskFiles,
    hosted: (file: PinnedFile) =>
      Promise.resolve({ _tag: "Left" as const, left: `no hosted file in this test (${file.name})` }),
  },
  tex: importTex,
};
await using _run = await videoRun(bag);

/** The engine's catalog: the narration languages and the voices. */
export const CATALOG = getEngine(bag).catalog;

/** The origin of aula's host, from the engine. */
export const HOSTED_ORIGIN = getEngine(bag).site.hostedOrigin();

/** The English default aula voice's weight file: the sites of the tests are English. */
const englishWeights = catalogVoice(CATALOG, catalogLanguage(CATALOG, "en").defaultVoice).files[0];
if (englishWeights == null) throw new Error("the English default voice has no weight file");
export const ENGLISH_WEIGHTS = englishWeights;

/** The path of aula-voice's weight file on a site, from the site root. */
export const SITE_WEIGHTS = await siteUrlOf(bag, ENGLISH_WEIGHTS);

/** The files of the English G2P. */
export const ENGLISH_G2P = CATALOG.textModels.filter((one) => one.language === "en").flatMap((one) => one.files);

/** Whether `path` is the model file of the English G2P. The page reads it when a worker first reads text. */
export const isG2pFile = (path: string): boolean => /\/g2p_en-[0-9a-f]{8}\.safetensors$/.test(path);

const SITE_URLS = new Map<string, string>([[ENGLISH_WEIGHTS.sha256, SITE_WEIGHTS]]);
for (const file of [...ENGLISH_G2P, ...CATALOG.voices.flatMap((voice) => voice.files)])
  SITE_URLS.set(file.sha256, await siteUrlOf(bag, file));

/** Where a site with copies serves `file`, from the site root. */
export function siteUrl(file: PinnedFile): string {
  const url = SITE_URLS.get(file.sha256);
  if (url == null) throw new Error(`no place for ${file.name}`);
  return url;
}

/** Whether `url` is aula-voice's weight file of a site. */
export const isSiteWeights = (url: string): boolean => new URL(url).pathname.endsWith(`/${SITE_WEIGHTS}`);

/** Whether `url` is on a host of aula, outside the site. */
const STEM_HOST = CATALOG.tracks[0]?.instruments[0]?.takes[0]?.host ?? "";

export const isHosted = (url: string): boolean =>
  [...ENGLISH_G2P, ...CATALOG.voices.flatMap((voice) => voice.files)].some((file) => url.startsWith(file.host)) ||
  (STEM_HOST !== "" && url.startsWith(STEM_HOST));
