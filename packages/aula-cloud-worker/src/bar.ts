// The top bar of each page of the web app (aula-ui): the path of the page, the other projects,
// the signed-in user, its email, code mode and the app for About. A page says where it is
// (`Where`), and `barOf` makes the bar. `videoBar` adds the level of a video.

import type { Capabilities } from "@beff/diy";
import { cloudApp } from "aula-cloud-core";
import type { RunStorageCapability } from "aula-engine/run-storage";
import type { TopBarAbout, TopBarData, TopBarLevel } from "aula-ui/data";

import type { BindingsCapability } from "./capabilities.ts";
import { displayNameOf } from "./names.ts";
import { cloudVersion } from "./inertia.ts";
import { codeModeOf } from "./preferences.ts";
import { getArchivedRepositoriesMemoized } from "./records.ts";
import { getRepositoryIdsMemoized } from "./repos.ts";
import { getRepositoryNamesMemoized } from "./repository-names.ts";
import { sessionEmail, sessionUser } from "./session.ts";

/** The draft of a video: its branch and its name. */
export interface DraftOfVideo {
  readonly branch: string;
  readonly name: string;
}

/** Where a page is: a page of no repository, or a page of a repository. */
export type Where =
  | { readonly page: "home" }
  | { readonly page: "repository"; readonly repository: string }
  | { readonly page: "error" };

/** The path of the top bar of a page. The bar shows the last level. The home pages have one level,
 * "Projects". `names` are the names of the repositories by id. */
function pathOf(where: Where, names: ReadonlyMap<string, string>): readonly TopBarLevel[] {
  if (where.page === "home") return [{ kind: "projects", name: "Projects", href: "/" }];
  if (where.page === "error") return [{ kind: "projects", name: "Error", href: "/" }];
  const { repository } = where;
  return [
    {
      kind: "project",
      name: displayNameOf(names, repository),
      href: cloudApp.href({ to: "/projects/{repository}", params: { repository } }),
    },
  ];
}

/** The commit of aula that this Worker was built from, or "" for a local build: scripts/build.ts
 * defines it. */
declare const AULA_COMMIT_SHA: string;

/** The app, for About: its version, and its commit when the build has one. */
const about = (): TopBarAbout => ({
  name: "aula-cloud",
  version: cloudVersion(),
  commit:
    AULA_COMMIT_SHA === ""
      ? null
      : { hash: AULA_COMMIT_SHA, href: `https://github.com/lucasavila00/aula/commit/${AULA_COMMIT_SHA}` },
});

/** The top bar of a page at `where`: its path, the other projects, the signed-in user, its email,
 * code mode and the app. */
export async function barOf(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  request: Request,
  where: Where,
): Promise<TopBarData> {
  const user = sessionUser(request);
  const [codeMode, names, archived, ids] = await Promise.all([
    user === "" ? false : codeModeOf(capabilities, user),
    getRepositoryNamesMemoized(capabilities),
    getArchivedRepositoriesMemoized(capabilities),
    getRepositoryIdsMemoized(capabilities),
  ]);
  const path = pathOf(where, names);
  return {
    home: "/",
    path,
    projects: ids
      .filter((id) => !archived.includes(id))
      .map((repository) => ({
        name: displayNameOf(names, repository),
        href: cloudApp.href({ to: "/projects/{repository}", params: { repository } }),
      }))
      .filter(({ href }) => href !== path[0]?.href),
    user: user === "" ? null : user,
    email: sessionEmail(request),
    codeMode,
    about: about(),
    signIn: null,
  };
}

/** The top bar of a page of a video, from `bar`, the bar of its repository: the video is the last
 * level. A video of a draft has its draft between the project and the video. The requests of the
 * bar thus do not wait for the title of the video. */
export function videoBar(
  bar: TopBarData,
  repository: string,
  video: {
    /** The draft of the video, or null for a video of main. */
    readonly draft: DraftOfVideo | null | undefined;
    readonly title: string;
    readonly href: string;
  },
): TopBarData {
  const level: TopBarLevel = { kind: "video", name: video.title, href: video.href };
  if (video.draft == null) return { ...bar, path: [...bar.path, level] };
  const { branch, name } = video.draft;
  const href = cloudApp.href({ to: "/projects/{repository}/drafts/{...branch}", params: { repository, branch } });
  return { ...bar, path: [...bar.path, { kind: "draft", name, href }, level] };
}
