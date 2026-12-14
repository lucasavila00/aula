// The files that the page loads from aula's hosts on a site with no copy (#956): aula-voice's
// weight file (`AULA_VOICE_HOST`), the stems (`MUSIC_HOST`) and the Phonon files. The web tests
// never download from the internet (#1530): `aula web` serves those files from the CLI's asset
// cache, and each site of the tests is built with `aula site --copy-assets` (build-sites.ts), so
// it serves them from its own `aula-assets/`. Both fill the asset cache with the product's
// download, and the page loads each file with its own code.

import { assetPath, SITE_ASSETS } from "../aula-narration/src/assets.ts";
import { AULA_VOICE_HOST, AULA_VOICE_WEIGHTS } from "../aula-narration/src/aula-voice.ts";
import { MUSIC_HOST } from "../aula-narration/src/music.ts";

/** The end of the path of aula-voice's weight file on a site or on `aula web`:
 * `aula-assets/<sha256>/aula-voice.avw`. */
export const SITE_WEIGHTS = `${SITE_ASSETS}${assetPath(AULA_VOICE_WEIGHTS)}`;

/** Whether `url` is aula-voice's weight file of a site or of `aula web`. */
export const isSiteWeights = (url: string): boolean => new URL(url).pathname.endsWith(`/${SITE_WEIGHTS}`);

/** Whether `url` is on a host of aula, outside the site. */
export const isHosted = (url: string): boolean => url.startsWith(AULA_VOICE_HOST) || url.startsWith(MUSIC_HOST);
