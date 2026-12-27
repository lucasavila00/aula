// The files that the page loads from aula's hosts on a site with no copy (#956): aula-voice's
// weight files and the stems. The web tests
// never download from the internet (#1530): each site of the tests is built with
// `aula build --copy-cdn` (build-sites.ts), so it serves them from its own `aula-cdn/`. The build fills the asset cache with the product's
// download, and the page loads each file with its own code.

import { getEngine } from "aula-engine";
import { pageEngine, voiceFiles } from "aula-engine/test";

/** The origin of aula's host, from the engine. */
export const HOSTED_ORIGIN = getEngine(await pageEngine()).site.hostedOrigin();

/** The weight file of the English voice: the sites of the tests are English. */
export const ENGLISH_WEIGHTS = voiceFiles("en").weights;

/** The path of aula-voice's weight file on a site, from the site root. */
export const SITE_WEIGHTS = `${ENGLISH_WEIGHTS.host}${ENGLISH_WEIGHTS.name}`.slice(HOSTED_ORIGIN.length + 1);

/** The stems of the music of a video: pulse, piano, pad and bass. */
export const STEMS = 4;

/** Whether `path` is the model file of the English G2P. No page asks for it. */
export const isG2pFile = (path: string): boolean => /\/g2p_en-[0-9a-f]{8}\.safetensors$/.test(path);

/** Whether `url` is aula-voice's weight file of a site. */
export const isSiteWeights = (url: string): boolean => new URL(url).pathname.endsWith(`/${SITE_WEIGHTS}`);

/** Whether `url` is on the host of aula, outside the site. */
export const isHosted = (url: string): boolean => url.startsWith(`${HOSTED_ORIGIN}/`);
