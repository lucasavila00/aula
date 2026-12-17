// The files that the page loads from aula's hosts on a site with no copy (#956): aula-voice's
// weight file (`AULA_VOICE_HOST`), the stems (`MUSIC_HOST`) and the Phonon files. The web tests
// never download from the internet (#1530): `aula web` serves those files from the CLI's asset
// cache, and each site of the tests is built with `aula site --copy-assets` (build-sites.ts), so
// it serves them from its own `aula-assets/`. Both fill the asset cache with the product's
// download, and the page loads each file with its own code.

import { readFile } from "node:fs/promises";

import { getEngineMemoized, type PinnedFile, memoryStorage } from "aula-engine";
import { packagedFiles } from "aula-engine/node";
import { AULA_VOICE_HOST, AULA_VOICE_WEIGHTS } from "aula-voice";
import { MUSIC_HOST } from "aula-music";

const engine = await getEngineMemoized({
  runStorage: memoryStorage(),
  assets: {
    ...packagedFiles((url) => readFile(url)),
    hosted: (file) => Promise.reject(new Error(`no hosted file in this test (${file.name})`)),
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

/** The path of aula-voice's weight file on a site or on `aula web`, from the site root. */
export const SITE_WEIGHTS = siteUrl(AULA_VOICE_WEIGHTS);

/** Whether `url` is aula-voice's weight file of a site or of `aula web`. */
export const isSiteWeights = (url: string): boolean => new URL(url).pathname.endsWith(`/${SITE_WEIGHTS}`);

/** Whether `url` is on a host of aula, outside the site. */
export const isHosted = (url: string): boolean => url.startsWith(AULA_VOICE_HOST) || url.startsWith(MUSIC_HOST);
