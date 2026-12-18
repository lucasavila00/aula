// The files that the page loads from aula's hosts on a site with no copy (#956): aula-voice's
// weight files (the hosts of the engine's catalog), the stems and the Phonon files. The web tests
// never download from the internet (#1530): `aula web` serves those files from the CLI's asset
// cache, and each site of the tests is built with `aula site --copy-assets` (build-sites.ts), so
// it serves them from its own `aula-assets/`. Both fill the asset cache with the product's
// download, and the page loads each file with its own code.

import { readFile } from "node:fs/promises";

import { catalogLanguage, getEngineMemoized, type PinnedFile, memoryStorage } from "aula-engine";
import { packagedFiles } from "aula-engine/node";

const engine = await getEngineMemoized({
  runStorage: memoryStorage(),
  assets: {
    ...packagedFiles((url) => readFile(url)),
    hosted: (file) => Promise.resolve({ _tag: "Left" as const, left: `no hosted file in this test (${file.name})` }),
  },
});

/** Where a site with copies and `aula web` serve `file`, from the site root (`site-paths` of the
 * engine): `aula-assets/<sha256>/<file>`. */
export function siteUrl(file: PinnedFile): string {
  const options = { build: "", series: [], hosted: [file], localAssets: true };
  const [hosted] = engine.site.sitePaths([], options).hosted;
  if (hosted == null) throw new Error(`no place for ${file.name}`);
  return hosted.url;
}

/** The engine's catalog: the narration languages and the voices. */
export const CATALOG = engine.site.catalog();

/** aula-voice's English weight file: the sites of the tests are English. */
export const ENGLISH_WEIGHTS = catalogLanguage(CATALOG, "en").aulaVoice;

/** The path of aula-voice's weight file on a site or on `aula web`, from the site root. */
export const SITE_WEIGHTS = siteUrl(ENGLISH_WEIGHTS);

/** Whether `url` is aula-voice's weight file of a site or of `aula web`. */
export const isSiteWeights = (url: string): boolean => new URL(url).pathname.endsWith(`/${SITE_WEIGHTS}`);

/** Whether `url` is on a host of aula, outside the site. */
const STEM_HOST = CATALOG.tracks[0]?.instruments[0]?.takes[0]?.host ?? "";

export const isHosted = (url: string): boolean =>
  CATALOG.languages.some((row) => url.startsWith(row.aulaVoice.host)) ||
  (STEM_HOST !== "" && url.startsWith(STEM_HOST));
