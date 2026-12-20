// The top bar of each page of the web app (aula-ui): the path of the page, the other projects,
// the signed-in user, its email and code mode. A page says where it is (`Where`), and `barOf`
// makes the bar.

import type { Capabilities } from "@beff/diy";
import { cloudApp } from "aula-cloud-core";
import type { TopBarData, TopBarLevel } from "aula-ui/data";

import { versionsOfRepository } from "./cache.ts";
import type { BindingsCapability } from "./capabilities.ts";
import { displayDraftName } from "./drafts.ts";
import { codeModeOf } from "./preferences.ts";
import { archivedRepositories, type PipelineRecord } from "./records.ts";
import { repositoryNames } from "./repos.ts";
import { sessionEmail, sessionUser } from "./session.ts";

/** Where a page is: what the path of its top bar is made of. */
export type Where =
  | { readonly page: "home" }
  | { readonly page: "project"; readonly repository: string }
  | { readonly page: "draft"; readonly repository: string; readonly branch: string; readonly name: string }
  | {
      readonly page: "commit";
      readonly repository: string;
      readonly commit: string;
      readonly pipeline: PipelineRecord | null | undefined;
    }
  | { readonly page: "build"; readonly pipeline: PipelineRecord }
  | { readonly page: "version"; readonly repository: string; readonly version: number }
  | {
      readonly page: "video";
      readonly pipeline: PipelineRecord;
      readonly title: string;
      readonly href: string;
      /** True when the link is `/r/<repository>/@<commit>/` or `/r/<repository>/@<commit>/<video>/`. */
      readonly pinned: boolean;
    }
  | { readonly page: "video-diff"; readonly repository: string; readonly title: string; readonly href: string }
  | { readonly page: "error" };

/** The repositories, with no archived repository. */
export async function shownRepositories(capabilities: Capabilities<BindingsCapability>): Promise<string[]> {
  const archived = new Set(await archivedRepositories(capabilities));
  return (await repositoryNames(capabilities)).filter((name) => !archived.has(name));
}

/** The version of main that the build of `commit` is, or null. */
export async function versionOfBuild(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  branch: string,
  commit: string,
): Promise<number | null | undefined> {
  if (branch !== "main") return null;
  return (await versionsOfRepository(capabilities, repository)).find((version) => version.commit === commit)?.number;
}

const shortCommit = (commit: string): string => commit.slice(0, 7);

const projectLevel = (repository: string): TopBarLevel => ({
  kind: "project",
  name: repository,
  href: cloudApp.href({ to: "/projects/{repository}", params: { repository } }),
});

const draftLevel = (repository: string, branch: string, name: string): TopBarLevel => ({
  kind: "draft",
  name,
  href: cloudApp.href({ to: "/projects/{repository}/drafts/{...branch}", params: { repository, branch } }),
});

const versionLevel = (repository: string, version: number): TopBarLevel => ({
  kind: "version",
  name: `v${String(version)}`,
  href: cloudApp.href({ to: "/projects/{repository}/history/{version}", params: { repository, version } }),
});

/** The level of the source of a pipeline under its project: its version when the pipeline is a version of
 * main, its draft when it is not, and none for a commit of main that is no version. */
async function sourceLevel(
  capabilities: Capabilities<BindingsCapability>,
  pipeline: PipelineRecord,
): Promise<readonly TopBarLevel[]> {
  if (pipeline.branch !== "main") {
    const name = await displayDraftName(capabilities, pipeline.repository, pipeline.branch);
    return [draftLevel(pipeline.repository, pipeline.branch, name)];
  }
  const version = await versionOfBuild(capabilities, pipeline.repository, pipeline.branch, pipeline.commit);
  return version == null ? [] : [versionLevel(pipeline.repository, version)];
}

/** The path of the top bar of a page: the project, then the draft or the version, then the page.
 * A video names only the project and the video. With Code mode on, a video pinned to a commit
 * also names the draft or the version. The home pages have one level, "Projects". */
async function pathOf(
  capabilities: Capabilities<BindingsCapability>,
  where: Where,
  codeMode: boolean,
): Promise<readonly TopBarLevel[]> {
  if (where.page === "home") return [{ kind: "projects", name: "Projects", href: "/" }];
  if (where.page === "project") return [projectLevel(where.repository)];
  if (where.page === "draft") {
    return [projectLevel(where.repository), draftLevel(where.repository, where.branch, where.name)];
  }
  if (where.page === "commit") {
    const href = cloudApp.href({
      to: "/projects/{repository}/commit/{commit}",
      params: { repository: where.repository, commit: where.commit },
    });
    return [
      projectLevel(where.repository),
      ...(where.pipeline == null ? [] : await sourceLevel(capabilities, where.pipeline)),
      { kind: "commit", name: shortCommit(where.commit), href },
    ];
  }
  if (where.page === "version") return [projectLevel(where.repository), versionLevel(where.repository, where.version)];
  if (where.page === "video-diff") {
    return [projectLevel(where.repository), { kind: "video", name: where.title, href: where.href }];
  }
  if (where.page === "error") return [{ kind: "projects", name: "Error", href: "/" }];
  const { pipeline } = where;
  if (where.page === "build") {
    const href = cloudApp.href({
      to: "/repositories/{project}/pipelines/{commit}/{kind}/{n}",
      params: { project: pipeline.repository, commit: pipeline.commit, kind: pipeline.kind, n: pipeline.n },
    });
    return [
      projectLevel(pipeline.repository),
      ...(await sourceLevel(capabilities, pipeline)),
      { kind: "build", name: `Build ${String(pipeline.n)}`, href },
    ];
  }
  const video: TopBarLevel = { kind: "video", name: where.title, href: where.href };
  const source = codeMode && where.pinned ? await sourceLevel(capabilities, pipeline) : [];
  return [projectLevel(pipeline.repository), ...source, video];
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
  const path = await pathOf(capabilities, where, codeMode);
  const project = path[0]?.kind === "project" ? path[0].name : null;
  return {
    home: "/",
    path,
    projects: (await shownRepositories(capabilities))
      .filter((name) => name !== project)
      .map((name) => ({ name, href: cloudApp.href({ to: "/projects/{repository}", params: { repository: name } }) })),
    user: user === "" ? null : user,
    email: sessionEmail(request),
    codeMode,
    signIn: null,
  };
}
