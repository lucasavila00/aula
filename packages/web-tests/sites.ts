// The sites that the web tests serve, each made by `aula site` (packages/aula-cli-src/src/site.ts)
// into a folder of this package, which Git ignores.
import { fileURLToPath } from "node:url";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** The real videos of this repository, as the public website has them: `aula site projects/`. */
export const PROJECTS_SITE = here("site/projects");

/** The example projects, with their section: `aula site examples/`. */
export const EXAMPLES_SITE = here("site/examples");

/** The title that `aula site` gives the site of the examples (`--title`). */
export const EXAMPLES_TITLE = "Aula examples";
