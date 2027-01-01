// The sites that the web tests serve, each made by `aula build` (crates/aula-runtime/src/checking/building.rs)
// into a folder of this package, which Git ignores.
import { fileURLToPath } from "node:url";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** The pages fixture videos: `aula build` in fixtures/pages. */
export const PAGES_SITE = here("site/pages");

/** The folder of a host (hosted-site.ts): its videos and the player. */
export const HOSTED_SITE = here("site/hosted");

/** The fixture videos as a host has them, on the clock of the golden frames (golden.spec.ts). */
export const GOLDEN_SITE = here("site/golden");

/** The fixture videos, as fixtures/aula.json lists them: `aula build` in fixtures. */
export const FIXTURES_SITE = here("site/fixtures");

/** The Spanish fixture: `aula build` in fixtures/language-es. */
export const SPANISH_SITE = here("site/spanish");

/** The Portuguese fixture: `aula build` in fixtures/language-pt-br. */
export const PORTUGUESE_SITE = here("site/portuguese");

/** The port of the server of `SPANISH_SITE`. */
export const SPANISH_PORT = "8771";

/** The playlist of two videos, as a host serves it under a base path: `aula build --base /videos/` in
 * fixtures/playlist. */
export const BASE_SITE = here("site/base");

/** The base path of `BASE_SITE` on its server. */
export const BASE_PATH = "/videos/";

/** A project with a music bed, with the files of aula's hosts in the site: `aula build --copy-cdn`
 * in offline-site/ (#958). */
export const OFFLINE_SITE = here("site/offline");

/** The project of `OFFLINE_SITE` with its final sounds in the site: `aula build --copy-cdn --prebuilt`
 * (prebuilt.spec.ts). */
export const PREBUILT_SITE = here("site/prebuilt");
