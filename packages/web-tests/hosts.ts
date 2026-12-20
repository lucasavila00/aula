// The files that the page loads from aula's hosts on a site with no copy (#956): aula-voice's
// weight files (the hosts of the engine's catalog), the stems and the Phonon files. The web tests
// never download from the internet (#1530): `aula web` serves those files from the CLI's asset
// cache, and each site of the tests is built with `aula site --copy-assets` (build-sites.ts), so
// it serves them from its own `aula-assets/`. Both fill the asset cache with the product's
// download, and the page loads each file with its own code.

import { readFile } from "node:fs/promises";

import type { Capabilities } from "@beff/diy";
import {
  catalogLanguage,
  catalogVoice,
  getEngine,
  type PinnedFile,
  memoryStorage,
  type RunStorageCapability,
} from "aula-engine";
import { packagedFiles, requireTex } from "aula-engine/node";
import { videoRun } from "../aula/src/run-engine.ts";

/** Where a site with copies and `aula web` serve `file`, from the site root (`site-paths` of the
 * engine): `aula-assets/<sha256>/<file>`. */
async function siteUrlOf(capabilities: Capabilities<RunStorageCapability>, file: PinnedFile): Promise<string> {
  const options = { build: "", series: [], hosted: [file], localAssets: true };
  const [hosted] = getEngine(capabilities).site.sitePaths([], options).hosted;
  if (hosted == null) throw new Error(`no place for ${file.name}`);
  return hosted.url;
}

const bag = {
  runStorage: memoryStorage(),
  assets: {
    ...packagedFiles((url) => readFile(url)),
    hosted: (file: PinnedFile) =>
      Promise.resolve({ _tag: "Left" as const, left: `no hosted file in this test (${file.name})` }),
  },
  tex: { sync: requireTex },
};
await using run = await videoRun(bag);

/** The engine's catalog: the narration languages and the voices. */
export const CATALOG = getEngine(bag).site.catalog();

/** The origin of aula's host, from the engine. */
export const HOSTED_ORIGIN = getEngine(bag).site.hostedOrigin();

/** The English default aula voice's weight file: the sites of the tests are English. */
const englishWeights = catalogVoice(CATALOG, catalogLanguage(CATALOG, "en").defaultVoice).files[0];
if (englishWeights == null) throw new Error("the English default voice has no weight file");
export const ENGLISH_WEIGHTS = englishWeights;

/** The path of aula-voice's weight file on a site or on `aula web`, from the site root. */
export const SITE_WEIGHTS = await siteUrlOf(bag, ENGLISH_WEIGHTS);

const SITE_URLS = new Map<string, string>([[ENGLISH_WEIGHTS.sha256, SITE_WEIGHTS]]);
for (const voice of CATALOG.voices) {
  for (const file of voice.files) SITE_URLS.set(file.sha256, await siteUrlOf(bag, file));
}

/** Where a site with copies and `aula web` serve `file`, from the site root. */
export function siteUrl(file: PinnedFile): string {
  const url = SITE_URLS.get(file.sha256);
  if (url == null) throw new Error(`no place for ${file.name}`);
  return url;
}

/** Whether `url` is aula-voice's weight file of a site or of `aula web`. */
export const isSiteWeights = (url: string): boolean => new URL(url).pathname.endsWith(`/${SITE_WEIGHTS}`);

/** Whether `url` is on a host of aula, outside the site. */
const STEM_HOST = CATALOG.tracks[0]?.instruments[0]?.takes[0]?.host ?? "";

export const isHosted = (url: string): boolean =>
  CATALOG.voices.some((voice) => voice.files.some((file) => url.startsWith(file.host))) ||
  (STEM_HOST !== "" && url.startsWith(STEM_HOST));
