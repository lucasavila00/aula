// The listed workspace of a fake build: the projects of a test, already loaded.
import type { ListedWorkspace } from "../src/videos.ts";
import type { LocalVideo } from "../src/workspace.ts";

/** The workspace that lists `projects` (each loaded). */
export const listedOf = (projects: readonly LocalVideo[]): ListedWorkspace => ({
  ids: projects.map((project) => project.id),
  project: (id) => {
    const found = projects.find((project) => project.id === id);
    return found == null ? null : Promise.resolve({ _tag: "Right", right: found });
  },
});
