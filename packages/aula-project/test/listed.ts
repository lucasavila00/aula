// The listed repository of a fake build: the projects of a test, already loaded.
import type { ListedRepository } from "../src/videos.ts";
import type { LocalVideo } from "../src/loaded-repository.ts";

/** The repository that lists `projects` (each loaded). */
export const listedOf = (projects: readonly LocalVideo[]): ListedRepository => ({
  ids: projects.map((project) => project.id),
  project: (id) => {
    const found = projects.find((project) => project.id === id);
    return found == null ? null : Promise.resolve({ _tag: "Right", right: found });
  },
});
