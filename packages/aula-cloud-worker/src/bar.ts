// The top bar of each page of the web app (aula-ui): the path of the page, the other projects,
// the signed-in user, its email and code mode. A page says where it is (`Where`), and `barOf`
// makes the bar.

import type { Capabilities } from "@beff/diy";
import { cloudApp } from "aula-cloud-core";
import type { TopBarData, TopBarLevel } from "aula-ui/data";

import type { BindingsCapability } from "./capabilities.ts";
import { codeModeOf } from "./preferences.ts";
import { archivedRepositories } from "./records.ts";
import { repositoryNames } from "./repos.ts";
import { sessionEmail, sessionUser } from "./session.ts";

/** Where a page is: a page of no repository, a page of a repository, or a page of one of its videos. */
export type Where =
  | { readonly page: "home" }
  | { readonly page: "repository"; readonly repository: string }
  | { readonly page: "video"; readonly repository: string; readonly title: string; readonly href: string }
  | { readonly page: "error" };

/** The repositories, with no archived repository. */
export async function shownRepositories(capabilities: Capabilities<BindingsCapability>): Promise<string[]> {
  const archived = new Set(await archivedRepositories(capabilities));
  return (await repositoryNames(capabilities)).filter((name) => !archived.has(name));
}

/** The path of the top bar of a page. The bar shows the last level: the video on a page of a video,
 * and the repository on each other page of a repository. The home pages have one level, "Projects". */
function pathOf(where: Where): readonly TopBarLevel[] {
  if (where.page === "home") return [{ kind: "projects", name: "Projects", href: "/" }];
  if (where.page === "error") return [{ kind: "projects", name: "Error", href: "/" }];
  const { repository } = where;
  const project: TopBarLevel = {
    kind: "project",
    name: repository,
    href: cloudApp.href({ to: "/projects/{repository}", params: { repository } }),
  };
  return where.page === "video" ? [project, { kind: "video", name: where.title, href: where.href }] : [project];
}

/** The top bar of a page at `where`: its path, the other projects, the signed-in user, its email
 * and code mode. */
export async function barOf(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  where: Where,
): Promise<TopBarData> {
  const user = sessionUser(request);
  const codeMode = user !== "" ? await codeModeOf(capabilities, user) : false;
  const project = "repository" in where ? where.repository : null;
  return {
    home: "/",
    path: pathOf(where),
    projects: (await shownRepositories(capabilities))
      .filter((name) => name !== project)
      .map((name) => ({ name, href: cloudApp.href({ to: "/projects/{repository}", params: { repository: name } }) })),
    user: user === "" ? null : user,
    email: sessionEmail(request),
    codeMode,
    signIn: null,
  };
}
