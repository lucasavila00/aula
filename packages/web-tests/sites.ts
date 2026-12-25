// The sites that the web tests serve, each made by `aula build` (packages/aula-cli/src/build.ts)
// into a folder of this package, which Git ignores.
import { fileURLToPath } from "node:url";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** The pages fixture videos: `aula build` in fixtures/pages. */
export const PAGES_SITE = here("site/pages");

/** The pages fixture videos as aula-cloud builds them: `aula build --for-server`, so the site has no page at its
 * root (docs/contracts/build-play.md). */
export const HOSTED_SITE = here("site/hosted");

/** The metadata of `HOSTED_SITE`: the text of each sentence of its videos. */
export const HOSTED_METADATA = here("site/hosted.json");

/** The speech of `HOSTED_SITE`, as `aula narrate` writes it (hosted-speech.ts). */
export const HOSTED_SPEECH = here("site/hosted-speech");

/** The final sounds and the times of the videos of `HOSTED_SITE`: `aula mix`. */
export const HOSTED_MIX = here("site/hosted-mix");

/** The fixture videos, as fixtures/index.ts lists them: `aula build` in fixtures. */
export const FIXTURES_SITE = here("site/fixtures");

/** The Spanish fixture: `aula build` in fixtures/language-es. */
export const SPANISH_SITE = here("site/spanish");

/** The port of the server of `SPANISH_SITE`. */
export const SPANISH_PORT = "8771";

/** The playlist of two videos, as a host serves it under a base path: `aula build --base /videos/` in
 * fixtures/playlist. */
export const BASE_SITE = here("site/base");

/** The base path of `BASE_SITE` on its server. */
export const BASE_PATH = "/videos/";

/** A project with a music bed, with the files of aula's hosts in the site: `aula build --copy-cdn`
 * in packages/aula-cli/test/fixtures/offline-site (#958). */
export const OFFLINE_SITE = here("site/offline");

/** The project of `OFFLINE_SITE` with its final sounds in the site: `aula build --copy-cdn --prebuilt`
 * (prebuilt.spec.ts). */
export const PREBUILT_SITE = here("site/prebuilt");

/** The site of the fixtures served with no isolation headers, as a static host serves it
 * (isolation.spec.ts, voices-site.spec.ts): its page registers the isolation service worker, or
 * shows the error screen when it cannot be isolated (#1315). */
export const ISOLATION_SITE = "http://127.0.0.1:8770/";
