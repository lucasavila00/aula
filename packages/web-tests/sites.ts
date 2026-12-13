// The sites that the web tests serve, each made by `aula site` (packages/aula-cli-src/src/site.ts)
// into a folder of this package, which Git ignores.
import { fileURLToPath } from "node:url";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** The real videos of this repository, as the public website has them: `aula site projects/en/` (the site of one language). */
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

/** The site of the examples served with no isolation headers, as a static host serves it
 * (isolation.spec.ts, voices-site.spec.ts): its page registers the isolation service worker, or
 * shows the error screen when it cannot be isolated (#1315). */
export const ISOLATION_SITE = "http://127.0.0.1:8770/";
