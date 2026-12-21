// The top bar of each page of the web app (aula-ui): the path of the page, the other projects,
// the signed-in user, its email, code mode and the app for About. A page says where it is
// (`Where`), and `barOf` makes the bar.

import type { Capabilities } from "@beff/diy";
import { cloudApp } from "aula-cloud-core";
import type { TopBarAbout, TopBarData, TopBarLevel } from "aula-ui/data";

import type { BindingsCapability } from "./capabilities.ts";
import { displayNameOf } from "./names.ts";
import { cloudVersion } from "./inertia.ts";
import { codeModeOf } from "./preferences.ts";
import { archivedRepositories } from "./records.ts";
import { repositoryIds } from "./repos.ts";
import { repositoryNames } from "./repository-names.ts";
import { sessionEmail, sessionUser } from "./session.ts";

/** The draft of a video: its branch and its name. */
export interface DraftOfVideo {
  readonly branch: string;
  readonly name: string;
}

/** Where a page is: a page of no repository, a page of a repository, or a page of one of its videos. */
export type Where =
  | { readonly page: "home" }
  | { readonly page: "repository"; readonly repository: string }
  | {
      readonly page: "video";
      readonly repository: string;
      /** The draft of the video, or null for a video of main. */
      readonly draft: DraftOfVideo | null | undefined;
      readonly title: string;
      readonly href: string;
    }
  | { readonly page: "error" };

/** The ids of the repositories, with no archived repository. */
export async function shownRepositories(capabilities: Capabilities<BindingsCapability>): Promise<string[]> {
  const archived = new Set(await archivedRepositories(capabilities));
  return (await repositoryIds(capabilities)).filter((id) => !archived.has(id));
}

/** The path of the top bar of a page. The bar shows the last level: the video on a page of a video,
 * and the repository on each other page of a repository. The menu of the bar lists all the levels: a
 * video of a draft has its draft between the project and the video. The home pages have one level,
 * "Projects". `names` are the names of the repositories by id. */
function pathOf(where: Where, names: ReadonlyMap<string, string>): readonly TopBarLevel[] {
  if (where.page === "home") return [{ kind: "projects", name: "Projects", href: "/" }];
  if (where.page === "error") return [{ kind: "projects", name: "Error", href: "/" }];
  const { repository } = where;
  const project: TopBarLevel = {
    kind: "project",
    name: displayNameOf(names, repository),
    href: cloudApp.href({ to: "/projects/{repository}", params: { repository } }),
  };
  if (where.page === "repository") return [project];
  const video: TopBarLevel = { kind: "video", name: where.title, href: where.href };
  if (where.draft == null) return [project, video];
  const { branch, name } = where.draft;
  const href = cloudApp.href({ to: "/projects/{repository}/drafts/{...branch}", params: { repository, branch } });
  return [project, { kind: "draft", name, href }, video];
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
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  where: Where,
): Promise<TopBarData> {
  const user = sessionUser(request);
  const codeMode = user !== "" ? await codeModeOf(capabilities, user) : false;
  const names = await repositoryNames(capabilities);
  const path = pathOf(where, names);
  return {
    home: "/",
    path,
    projects: (await shownRepositories(capabilities))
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
