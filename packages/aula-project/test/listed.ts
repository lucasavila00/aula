// The listed workspace of a fake build: the projects of a test, already loaded.
import type { ListedWorkspace } from "../src/videos.ts";
import type { LocalVideo } from "../src/workspace.ts";

/** A site with no title and no series. */
export const NO_SITE: ListedWorkspace["site"] = { root: "series", title: "", description: null, series: [] };

/** The workspace that lists `projects` (each loaded), with the site `site`. */
export const listedOf = (projects: readonly LocalVideo[], site: ListedWorkspace["site"]): ListedWorkspace => ({
  site,
  ids: projects.map((project) => project.id),
  project: (id) => {
    const found = projects.find((project) => project.id === id);
    return found == null ? null : Promise.resolve({ _tag: "Right", right: found });
  },
});
