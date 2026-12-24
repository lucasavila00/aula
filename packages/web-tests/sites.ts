// The sites that the web tests serve, each made by `aula build` (packages/aula-cli/src/build.ts)
// into a folder of this package, which Git ignores.
import { fileURLToPath } from "node:url";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** The pages fixture videos: `aula build` in fixtures/pages. */
export const PAGES_SITE = here("site/pages");

/** The pages fixture videos as aula-cloud builds them: `aula build --json-metadata`, so the site has no page at its
 * root (docs/contracts/build-play.md). */
export const HOSTED_SITE = here("site/hosted");

/** The metadata of `HOSTED_SITE`: the text of each sentence of its videos. */
export const HOSTED_METADATA = here("site/hosted.json");

/** The fixture videos, as fixtures/index.ts lists them: `aula build` in fixtures. */
export const FIXTURES_SITE = here("site/fixtures");

/** The Spanish fixture: `aula build` in fixtures/language-es. */
export const SPANISH_SITE = here("site/spanish");

/** The port of the server of `SPANISH_SITE`. */
export const SPANISH_PORT = "8771";

/** The series of two videos, as a host serves it under a base path: `aula build --base /videos/` in
 * fixtures/series. */
export const BASE_SITE = here("site/base");

/** The base path of `BASE_SITE` on its server. */
export const BASE_PATH = "/videos/";

/** A project with a music bed, with the files of aula's hosts in the site: `aula build --copy-cdn`
 * in packages/aula-cli/test/fixtures/offline-site (#958). */
export const OFFLINE_SITE = here("site/offline");

/** The project of `OFFLINE_SITE` with its speech in the site: `aula build --copy-cdn --pre-narrate`
 * (pre-narrated.spec.ts). */
export const PRE_NARRATED_SITE = here("site/pre-narrated");

/** The site of the fixtures served with no isolation headers, as a static host serves it
 * (isolation.spec.ts, voices-site.spec.ts): its page registers the isolation service worker, or
 * shows the error screen when it cannot be isolated (#1315). */
export const ISOLATION_SITE = "http://127.0.0.1:8770/";
