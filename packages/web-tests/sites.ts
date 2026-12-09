// The sites that the web tests serve, each made by `site` of aula-cli-src (`aula site`) into a
// folder of this package, which Git ignores. build-site.ts makes the sites that load the hosted files
// from the hosts server of the tests (hosts.ts).
import { fileURLToPath } from "node:url";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** The real videos of this repository, as the public website has them: `aula site projects/`. */
export const PROJECTS_SITE = here("site/projects");

/** The example videos, as examples/index.ts lists them: `aula site examples/`. */
export const EXAMPLES_SITE = here("site/examples");

/** The series of two videos, as a host serves it under a base path: `aula site examples/series
 * --base /videos/`. */
export const BASE_SITE = here("site/base");

/** The base path of `BASE_SITE` on its server. */
export const BASE_PATH = "/videos/";

/** A project with a music bed, with the files of aula's hosts in the site: `aula site
 * packages/aula-cli-src/src/fixtures/offline-site --copy-assets` (#958). */
export const OFFLINE_SITE = here("site/offline");
