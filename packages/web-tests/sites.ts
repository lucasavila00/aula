// The sites that the web tests serve, each made by `aula build` (crates/aula-runtime/src/checking/building.rs)
// into a folder of this package, which Git ignores.
import { fileURLToPath } from "node:url";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** The pages fixture videos: `aula build` in fixtures/pages. */
export const PAGES_SITE = here("site/pages");

/** The build of the pages fixture videos for a host, `aula build --for-server` (docs/contracts/build-play.md), with the
 * player of `aula player`. */
export const HOSTED_SITE = here("site/hosted");

/** The file that `aula build` wrote in `HOSTED_SITE`: the text of each sentence of its videos. */
export const HOSTED_METADATA = here("site/hosted/aula-build.json");

/** The speech of `HOSTED_SITE`, as `aula narrate` writes it (hosted-speech.ts). */
export const HOSTED_SPEECH = here("site/hosted-speech");

/** The final sounds and the times of the videos of `HOSTED_SITE`: `aula mix`. */
export const HOSTED_MIX = here("site/hosted-mix");

/** The fixture videos as a host has them, on the clock of the golden frames (golden.spec.ts): `aula build --for-server`,
 * its metadata, the speech and `aula mix`. */
export const GOLDEN_SITE = here("site/golden");
export const GOLDEN_METADATA = here("site/golden/aula-build.json");
export const GOLDEN_SPEECH = here("site/golden-speech");
export const GOLDEN_MIX = here("site/golden-mix");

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
