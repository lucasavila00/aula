// The web app of the app's origin: each page and action needs a session, else the browser goes to
// /login. A signed-in person is a writer: they see the published videos of every project and its
// series, the drafts, what a draft changes, and publish it. With code mode on they also see
// the code and the builds. The agent writes every change; the web app writes no video. Only
// levelOf (session.ts) tells a signed-in person from no session.
//
// Each page is a route here that reads its data and answers an Inertia page (inertia.ts): the
// React component of aula-cloud-client's pages.tsx and its props. Each action (create, archive,
// rename, Publish, Close) is a route that does the work and redirects. The git views are Cloudflare's: the handler of
// @cloudflare/artifacts at /api/artifacts/ serves the reads of the Kumo block and of its hooks,
// and only to a signed-in person (session.ts). Nothing writes through it.
//
// The pages of the domains: Projects (the front page and each project, with its Drafts and its
// History), Builds (code mode) and Video (the page of a video link: the app's top bar, then
// the video in a frame of the media origin). The History of a project is main in git (ADR 31):
// its versions, and what each changed. A build link goes to its project, its draft and, if it is
// a version, the version. Every page has the top bar (aula-ui): the path of the page (pathOf),
// the other projects and the signed-in user.

import type { Capabilities } from "@beff/diy";
import { type AuthorizeRule, createArtifactsHandler } from "@cloudflare/artifacts/server";
import type { TopBarData, TopBarLevel } from "aula-ui/data";
import {
  branchUrl,
  changesLine,
  COMMITS_PER_PAGE,
  commitUrl,
  draftsUrl,
  draftVideoChangesUrl,
  jobUrl,
  repositoryUrl,
  siteUrl,
  splitCodePath,
  stillUrl,
  versionUrl,
  versionVideoChangesUrl,
  videoLinks,
  type BranchRow,
  type Check,
  type CodeLocation,
  type CommitDetail,
  type CommitRow,
  type DeploymentRow,
  type JobDetail,
  type JobRow,
  type PageProps,
  type Pages,
  type Published,
  type RepositoryRow,
  type Version,
  type VersionRow,
  type Video,
  type VideoLink,
  type VideosProps,
} from "aula-cloud-core";

import { behindOfBuild } from "./behind.ts";
import { type Built, readJob, readThumbnail, retryJob } from "./build.ts";
import {
  archiveRef,
  draftState,
  forgetRepository,
  mainOf,
  refMoved,
  refsOf as cachedRefs,
  versionsAt,
  versionsFromGit,
  versionsOfRepository,
} from "./cache.ts";
import {
  type BindingsCapability,
  type FetchCapability,
  type WallClockCapability,
  isoTime,
  parseTime,
} from "./capabilities.ts";
import { changesFor } from "./changes-for.ts";
import { cleanDraftName, displayDraftName, displayDraftNameOf, draftNamesOf, renameDraft } from "./drafts.ts";
import { decodePath, settings, text } from "./env.ts";
import { actionFields, away, cloudVersion, isVisit, page as inertiaPage, redirect } from "./inertia.ts";
import { mediaUrl } from "./media-auth.ts";
import {
  archiveRepository,
  archivedRepositories,
  archivedRepository,
  currentJob,
  jobIsActive,
  jobOf,
  jobs,
  jobsOf,
  newestJob,
  type JobRecord,
} from "./records.ts";
import {
  historyOf,
  makeRepository,
  password,
  pushRefs,
  REPOSITORY_RULE,
  repository as openRepository,
  repositoryNames,
  validRepository,
} from "./repos.ts";
import { clientCallback } from "./oauth.ts";
import { codeModeOf, updatePreferences } from "./preferences.ts";
import { callback, levelOf, login, logout, sessionEmail, sessionUser, signedOut, webSignIn } from "./session.ts";
import { readSite } from "./site.ts";
import { publishBase, squashedOf } from "./squash.ts";

/** The namespace of the binding ARTIFACTS, as the handler and the block name it. */
const NAMESPACE = "default";
const API = "/api/artifacts";

/** The handler of the reads of the git views, one for each binding. */
const handlers = new WeakMap<Artifacts, (request: Request) => Promise<Response>>();

function artifactsHandler(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
): (request: Request) => Promise<Response> {
  const found = handlers.get(capabilities.bindings.ARTIFACTS);
  if (found != null) return found;
  const reads: AuthorizeRule = async (request) =>
    (await levelOf(capabilities, request)) === "writer"
      ? true
      : { allowed: false, status: 401, message: "sign in again" };
  const handler = createArtifactsHandler({
    namespaces: { [NAMESPACE]: capabilities.bindings.ARTIFACTS },
    basePath: API,
    authorize: {
      namespaces: false,
      namespace: false,
      tokens: false,
      fork: false,
      import: false,
      "from-template": false,
      repos: { GET: reads, POST: false },
      repo: { GET: reads, DELETE: false },
      log: { GET: reads },
      refs: { GET: reads },
      paths: { GET: reads },
      commit: { GET: reads },
      tree: { GET: reads },
      blob: { GET: reads },
      file: { GET: reads },
      raw: { GET: reads },
    },
  });
  handlers.set(capabilities.bindings.ARTIFACTS, handler);
  return handler;
}

/** The step that the pages show for a job that is not ended. */
const stepOfRow = (row: JobRecord): string | null | undefined =>
  row.state === "accepted" ? "Not started" : row.state === "queued" ? "In the queue" : row.step;

/** The state of a job as the check of a commit, a draft or a version: `none` for a commit with no
 * job. */
const checkOfRow = (row: JobRecord | null | undefined, built?: Built | null | undefined): Check => {
  if (row == null) return { state: "none" };
  if (row.state === "passed") return { state: "passed" };
  if (row.state === "failed" || row.state === "refused" || row.state === "stopped") {
    const errors = built != null && "errors" in built ? built.errors : (row.error ?? "");
    return { state: row.state, errors };
  }
  const step = stepOfRow(row);
  return { state: "building", ...(step == null || step === "" ? {} : { step }) };
};

/** The newest job that passed of a commit, or else its newest job: the check that the pages show,
 * and the result of the job when it has one. */
async function stateOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  commit: string,
): Promise<{
  readonly check: Check;
  readonly built: Built | null | undefined;
  readonly job: JobRecord | null | undefined;
}> {
  const current = await currentJob(capabilities, "build", repository, commit);
  if (current != null) {
    return { check: { state: "passed" }, built: await readJob(capabilities, current.id), job: current };
  }
  const newest = (await jobsOf(capabilities, repository, commit)).find((row) => row.kind === "build");
  if (newest == null) return { check: checkOfRow(null), built: null, job: null };
  if (jobIsActive(newest)) {
    return { check: checkOfRow(newest), built: null, job: newest };
  }
  const built = await readJob(capabilities, newest.id);
  return { check: checkOfRow(newest, built), built, job: newest };
}

const foldersOf = (built: Built | null | undefined): readonly string[] =>
  built == null || "errors" in built ? [] : built.videos;

/** The videos of the build of a commit of a repository, with the title, the description and the
 * chapters that the metadata file of its build gave (the site record), and their links: of the commit, or of main (published) when `commit`
 * is null. */
async function videosOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  built: Built | null | undefined,
  commit: string | null | undefined,
  jobId: string | null | undefined,
): Promise<Video[]> {
  if (built == null || "errors" in built) return [];
  const config = settings(capabilities.bindings);
  const links = videoLinks(config.app, repository, built.videos, commit);
  const site = await readSite(capabilities, built.site);
  return Promise.all(
    built.videos.map(async (video, at): Promise<Video> => {
      const known = site?.videos.find((one) => one.id === video);
      if (known == null) throw new Error(`the site ${built.site} has no video ${video}`);
      const { title, description, chapters } = known;
      return {
        video,
        title,
        description,
        chapters,
        link: links[at] ?? "",
        still: jobId == null || jobId === "" ? "" : stillUrl(jobId, video),
      };
    }),
  );
}

/** The published videos of a repository: the build of its main, by series (its site list). */
async function publishedOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  refs: readonly { readonly name: string; readonly commit: string }[],
): Promise<Published> {
  const main = refs.find(({ name }) => name === "main")?.commit;
  const mainJob = main == null ? null : await currentJob(capabilities, "build", repository, main);
  const built = mainJob == null ? null : await readJob(capabilities, mainJob.id);
  if (built == null || "errors" in built) return { kind: "series", series: [] };
  const videos = await videosOf(capabilities, repository, built, null, mainJob?.id);
  const site = await readSite(capabilities, built.site);
  if (site == null) throw new Error(`the site ${built.site} is missing`);
  return {
    kind: site.site.root,
    series: site.site.series
      .map(({ title, videos: ids }) => ({
        title,
        videos: ids.flatMap((id) => videos.filter((video) => video.video === id)),
      }))
      .filter((series) => series.videos.length > 0),
  };
}

const shortCommit = (commit: string): string => commit.slice(0, 7);

/** A time, relative to `now` (ms): "just now", "3 min ago", "2 h ago", "4 d ago". */
const relativeTime = (time: string, now: number): string => {
  const at = parseTime(time);
  if (Number.isNaN(at)) return time;
  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${String(minutes)} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${String(hours)} h ago`;
  return `${String(Math.floor(hours / 24))} d ago`;
};

/** Where a page is: what the path of its top bar is made of. */
type Where =
  | { readonly page: "home" }
  | { readonly page: "project"; readonly repository: string }
  | { readonly page: "draft"; readonly repository: string; readonly branch: string; readonly name: string }
  | {
      readonly page: "commit";
      readonly repository: string;
      readonly commit: string;
      readonly job: JobRecord | null | undefined;
    }
  | { readonly page: "build"; readonly job: JobRecord }
  | { readonly page: "version"; readonly repository: string; readonly version: number }
  | {
      readonly page: "video";
      readonly job: JobRecord;
      readonly title: string;
      readonly href: string;
      /** True when the link is `/r/<repository>/@<commit>/` or `/r/<repository>/@<commit>/<video>/`. */
      readonly pinned: boolean;
    }
  | { readonly page: "video-diff"; readonly repository: string; readonly title: string; readonly href: string }
  | { readonly page: "error" };

const projectLevel = (repository: string): TopBarLevel => ({
  kind: "project",
  name: repository,
  href: repositoryUrl(repository),
});

const versionLevel = (repository: string, version: number): TopBarLevel => ({
  kind: "version",
  name: `v${String(version)}`,
  href: versionUrl(repository, version),
});

/** The level of the source of a job under its project: its version when the job is a version of
 * main, its draft when it is not, and none for a commit of main that is no version. */
async function sourceLevel(
  capabilities: Capabilities<BindingsCapability>,
  job: JobRecord,
): Promise<readonly TopBarLevel[]> {
  if (job.branch !== "main") {
    const name = await displayDraftName(capabilities, job.project, job.branch);
    return [{ kind: "draft", name, href: branchUrl(job.project, job.branch) }];
  }
  const version = await versionOfBuild(capabilities, job.project, job.branch, job.commit);
  return version == null ? [] : [versionLevel(job.project, version)];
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
    return [
      projectLevel(where.repository),
      { kind: "draft", name: where.name, href: branchUrl(where.repository, where.branch) },
    ];
  }
  if (where.page === "commit") {
    return [
      projectLevel(where.repository),
      ...(where.job == null ? [] : await sourceLevel(capabilities, where.job)),
      { kind: "commit", name: shortCommit(where.commit), href: commitUrl(where.repository, where.commit) },
    ];
  }
  if (where.page === "version") return [projectLevel(where.repository), versionLevel(where.repository, where.version)];
  if (where.page === "video-diff") {
    return [projectLevel(where.repository), { kind: "video", name: where.title, href: where.href }];
  }
  if (where.page === "error") return [{ kind: "projects", name: "Error", href: "/" }];
  const { job } = where;
  if (where.page === "build") {
    return [
      projectLevel(job.project),
      ...(await sourceLevel(capabilities, job)),
      { kind: "build", name: `Build ${String(job.n)}`, href: jobUrl(job.project, job.commit, job.kind, job.n) },
    ];
  }
  const video: TopBarLevel = { kind: "video", name: where.title, href: where.href };
  const source = codeMode && where.pinned ? await sourceLevel(capabilities, job) : [];
  return [projectLevel(job.project), ...source, video];
}

/** A page, with the top bar: the path of the page, the other projects, the signed-in user, its
 * email and code mode. */
const page = async <Name extends keyof Pages>(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  component: Name,
  props: Omit<Pages[Name], keyof PageProps>,
  where: Where,
  status?: number | null | undefined,
): Promise<Response> => {
  const user = sessionUser(request);
  const email = sessionEmail(request);
  const codeMode = user !== "" ? await codeModeOf(capabilities, user) : false;
  const path = await pathOf(capabilities, where, codeMode);
  const project = path[0]?.kind === "project" ? path[0].name : null;
  const bar: TopBarData = {
    home: "/",
    path,
    projects: (await shownRepositories(capabilities))
      .filter((name) => name !== project)
      .map((name) => ({ name, href: repositoryUrl(name) })),
    user: user === "" ? null : user,
    email,
    codeMode,
    signIn: null,
  };
  // TypeScript cannot prove that the shared fields plus the route props are Pages[Name].
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the wrapper adds PageProps, and the route already typed the rest as Omit<Pages[Name], keyof PageProps>
  return inertiaPage(request, cloudVersion(), component, { bar, ...props } as Pages[Name], status);
};

/** The answer of an error of the web app: an Inertia visit gets the Error page, with the message
 * and the same status; any other request gets plain text. */
const errorPage = async (
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  status: number,
  message: string,
): Promise<Response> => {
  if (!isVisit(request)) return text(status, message);
  return page(capabilities, request, "Error", { status, message }, { page: "error" }, status);
};

/** The head of each branch of a repository (main too), from the cache of git, or null when there
 * is no repository. */
async function refsOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
): Promise<{ name: string; commit: string }[] | null | undefined> {
  return (await cachedRefs(capabilities, repository))?.heads.map(({ name, commit }) => ({ name, commit }));
}

/** The repositories, with no archived repository. */
async function shownRepositories(capabilities: Capabilities<BindingsCapability>): Promise<string[]> {
  const archived = new Set(await archivedRepositories(capabilities));
  return (await repositoryNames(capabilities)).filter((name) => !archived.has(name));
}

/** The page of the published videos of each repository: the videos of the build of its main. */
async function videosPage(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  errors: VideosProps["errors"],
): Promise<Response> {
  const rows: RepositoryRow[] = await Promise.all(
    (await shownRepositories(capabilities)).map(async (repository) => {
      const { kind, series } = await publishedOf(
        capabilities,
        repository,
        (await refsOf(capabilities, repository)) ?? [],
      );
      return { repository, kind, series };
    }),
  );
  const props = { repositories: rows, errors };
  return page(capabilities, request, "Videos", props, { page: "home" });
}

/** The thumbnail PNG of a video of a job, for a signed-in person. */
async function stillPage(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  jobPart: string,
  videoPart: string,
): Promise<Response> {
  const jobId = decodePath(jobPart);
  const video = decodePath(videoPart);
  if (jobId == null || video == null || jobId === "" || video === "") {
    return errorPage(capabilities, request, 404, "not found");
  }
  const object = await readThumbnail(capabilities, jobId, video);
  if (object == null) return errorPage(capabilities, request, 404, "not found");
  return new Response(object.body, {
    headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600" },
  });
}

/** The page of a repository: the published videos of its main, by series. */
async function mainPage(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  repository: string,
): Promise<Response> {
  const refs = await refsOf(capabilities, repository);
  if (refs == null) return errorPage(capabilities, request, 404, `there is no repository ${repository}`);
  const { kind, series } = await publishedOf(capabilities, repository, refs);
  const props = { repository, kind, series };
  return page(capabilities, request, "Repository", props, { page: "project", repository });
}

/** The page of the published videos of a repository, when a link has no video at its root. */
const repositoryPage = (repository: string): Response =>
  new Response(null, { status: 302, headers: { Location: repositoryUrl(repository) } });

/** The page of a video link: /r/<repository>/@<commit>/<video>/ plays the build of a commit,
 * /r/<repository>/<video>/ the build of main, and /r/<repository>/@<commit>/ the site root of that
 * build. The page is the app's: the top bar, then the site in a frame of the media origin with a
 * single-use grant for the signed-in user. */
async function videoLinkPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  request: Request,
  repository: string,
  commit: string | null | undefined,
  path: string,
): Promise<Response> {
  const video = path.replace(/\/$/, "");
  if (path !== "" && !path.endsWith("/")) return errorPage(capabilities, request, 404, "no video at this link");
  if (!validRepository(repository)) return errorPage(capabilities, request, 404, REPOSITORY_RULE);
  const at = commit ?? (await mainOf(capabilities, repository));
  if (at == null) return errorPage(capabilities, request, 404, `${repository} has no published video`);
  const current = await currentJob(capabilities, "build", repository, at);
  const build = current == null ? null : await readJob(capabilities, current.id);
  if (current == null || build == null) return errorPage(capabilities, request, 404, `${at} has no build yet`);
  if (path === "" && commit != null && commit !== "") {
    if ("errors" in build) return errorPage(capabilities, request, 404, "no video at this link");
    const site = await readSite(capabilities, build.site);
    if (site == null) return errorPage(capabilities, request, 404, "no video at this link");
    const user = sessionUser(request);
    const href = new URL(request.url).pathname;
    if (site.site.root === "video") {
      const known = site.videos[0];
      if (known == null) return errorPage(capabilities, request, 404, "no video at this link");
      const frame = await mediaUrl(capabilities, build.site, known.page, user);
      const props = { repository, video: known.id, title: known.title, frame };
      return page(capabilities, request, "Video", props, {
        page: "video",
        job: current,
        title: known.title,
        href,
        pinned: true,
      });
    }
    const frame = await mediaUrl(capabilities, build.site, "", user);
    const props = { repository, video: "", title: repository, frame };
    return page(capabilities, request, "Video", props, {
      page: "video",
      job: current,
      title: repository,
      href,
      pinned: true,
    });
  }
  if ("errors" in build || !build.videos.includes(video)) {
    if (commit == null && path === "") return repositoryPage(repository);
    return errorPage(capabilities, request, 404, "no video at this link");
  }
  const site = await readSite(capabilities, build.site);
  const known = site?.videos.find((one) => one.id === video);
  if (known == null) return errorPage(capabilities, request, 404, "no video at this link");
  const user = sessionUser(request);
  const granted = await mediaUrl(capabilities, build.site, known.page, user);
  const start = new URL(request.url).searchParams.get("t");
  const frame =
    start != null && /^[0-9]+$/.test(start) ? `${granted}${granted.includes("?") ? "&" : "?"}t=${start}` : granted;
  const props = { repository, video, title: known.title, frame };
  return page(capabilities, request, "Video", props, {
    page: "video",
    job: current,
    title: known.title,
    href: new URL(request.url).pathname,
    pinned: commit != null,
  });
}

/** The Drafts tab of a repository: every draft (not main), newest first, with its name, its id,
 * its state, its check, and when it was updated. */
async function branchesPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  request: Request,
  repository: string,
): Promise<Response> {
  const refs = await cachedRefs(capabilities, repository);
  if (refs == null) return errorPage(capabilities, request, 404, `there is no repository ${repository}`);
  const versions = await versionsAt(capabilities, repository, refs.heads.find(({ name }) => name === "main")?.commit);
  const drafts = refs.heads
    .filter(({ name }) => name !== "main")
    .map((head) => ({ head, state: draftState(head, refs, versions) }));
  using repo = await openRepository(capabilities, repository);
  if (repo == null) return errorPage(capabilities, request, 404, `there is no repository ${repository}`);
  const now = capabilities.clock.wall();
  const names = await draftNamesOf(capabilities, repository);
  const rows: BranchRow[] = [];
  for (const { head, state } of drafts) {
    const read = await repo.readCommit(head.commit);
    const time = read == null ? "" : isoTime(read.authoredAt * 1000);
    const stateOfHead = await stateOf(capabilities, repository, head.commit);
    rows.push({
      name: displayDraftNameOf(names, head.name),
      branch: head.name,
      state,
      check: stateOfHead.check,
      time,
      updated: relativeTime(time, now),
    });
  }
  const props = {
    repository,
    branches: rows.toSorted((a, b) => b.time.localeCompare(a.time) || a.branch.localeCompare(b.branch)),
  };
  return page(capabilities, request, "Branches", props, { page: "project", repository });
}

/** The history of a branch, newest first, a page of 30 commits: the commit, its author and time,
 * and the state of its build (its build JSON in R2, or its running step). The icon of each video
 * and the links are those of the build of the commit. */
async function commitsPage(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  url: URL,
  repository: string,
  branch: string,
): Promise<Response> {
  const refs = await refsOf(capabilities, repository);
  if (refs == null) return errorPage(capabilities, request, 404, `there is no repository ${repository}`);
  if (!refs.some(({ name }) => name === branch)) {
    return errorPage(capabilities, request, 404, `${repository} has no branch ${branch}`);
  }
  const offsetText = url.searchParams.get("offset");
  const parsed = Number(offsetText ?? "0");
  const offset = Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
  using repo = await openRepository(capabilities, repository);
  if (repo == null) return errorPage(capabilities, request, 404, `there is no repository ${repository}`);
  const log = await repo.log({ ref: branch, limit: COMMITS_PER_PAGE + 1, offset });
  const hasMore = log.length > COMMITS_PER_PAGE;
  const commits: CommitRow[] = await Promise.all(
    log.slice(0, COMMITS_PER_PAGE).map(async ({ hash, message, author, authoredAt }) => {
      return {
        hash,
        message,
        author: author.name,
        time: isoTime(authoredAt * 1000),
        check: (await stateOf(capabilities, repository, hash)).check,
      };
    }),
  );
  const name = branch === "main" ? branch : await displayDraftName(capabilities, repository, branch);
  const props = { repository, name, branch, commits, offset, hasMore };
  return page(
    capabilities,
    request,
    "Commits",
    props,
    branch === "main" ? { page: "project", repository } : { page: "draft", repository, branch, name },
  );
}

/** The page of one commit: its message, author and time, the state of its build, and its videos
 * when the build passed. The code diff against its parent is loaded by the web app (Kumo's
 * Artifacts diff view) only with code mode on, as on the Code tab. */
async function commitPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  request: Request,
  repository: string,
  sha: string,
): Promise<Response> {
  const config = settings(capabilities.bindings);
  if (!/^[0-9a-f]{40}$/.test(sha)) return errorPage(capabilities, request, 404, "not found");
  using repo = await openRepository(capabilities, repository);
  if (repo == null) return errorPage(capabilities, request, 404, `there is no repository ${repository}`);
  const commit = await repo.readCommit(sha);
  if (commit == null) return errorPage(capabilities, request, 404, `there is no commit ${sha} in ${repository}`);
  const state = await stateOf(capabilities, repository, sha);
  const current = await currentJob(capabilities, "build", repository, sha);
  const currentBuilt = current == null ? null : await readJob(capabilities, current.id);
  const videos: Video[] =
    currentBuilt != null && !("errors" in currentBuilt)
      ? await videosOf(capabilities, repository, currentBuilt, sha, current?.id)
      : [];
  const rows = await jobsOf(capabilities, repository, sha);
  const newest = rows.reduce<JobRecord | null | undefined>(
    (latest, row) => (latest == null || row.n > latest.n ? row : latest),
    null,
  );
  const detail: CommitDetail = {
    hash: commit.hash,
    message: commit.message,
    author: commit.author.name,
    time: isoTime(commit.authoredAt * 1000),
    check: state.check,
    videos: videos.map(({ video, title, link }): VideoLink => ({ video, title, link })),
    jobs: await Promise.all(rows.map((row) => jobRowOf(capabilities, row, capabilities.clock.wall()))),
  };
  const branch = newest?.branch;
  const name =
    branch == null ? null : branch === "main" ? branch : await displayDraftName(capabilities, repository, branch);
  const props = {
    repository,
    name,
    branch,
    commit: detail,
    changes: await changesFor(capabilities, config.app, repository, sha, () => null),
    behind: await behindOfBuild(capabilities, currentBuilt),
    retryable: newest == null || !jobIsActive(newest),
  };
  return page(capabilities, request, "Commit", props, { page: "commit", repository, commit: commit.hash, job: newest });
}

/** The heading of Changes of a draft: "version 3", or "nothing" when the draft has no published
 * base. */
function changesFromOf(versions: readonly Version[], history: Awaited<ReturnType<typeof historyOf>>): string {
  const base = publishBase(versions, history);
  return base == null ? "nothing" : `version ${String(base.version.number)}`;
}

/** The page of a draft: its state, who pushed its head and when, the builds of its head, what it
 * changes from the newest version that it has, its videos and the links of the same videos on
 * main, the commits that Publish squashes, and its code diff against main (the hooks of the
 * Artifacts SDK). `refused` is why Publish refused. */
async function branchPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  request: Request,
  repository: string,
  branch: string,
  refused: string | null | undefined,
): Promise<Response> {
  const config = settings(capabilities.bindings);
  const refs = await cachedRefs(capabilities, repository);
  if (refs == null) return errorPage(capabilities, request, 404, `there is no repository ${repository}`);
  const head = refs.heads.find(({ name }) => name === branch);
  if (head == null) return errorPage(capabilities, request, 404, `${repository} has no draft ${branch}`);
  const { commit } = head;
  const main = refs.heads.find(({ name }) => name === "main")?.commit;
  const versions = await versionsAt(capabilities, repository, main);
  const state = await stateOf(capabilities, repository, commit);
  const built = state.built;
  const mainBuilt = main == null ? null : (await stateOf(capabilities, repository, main)).built;
  const published = foldersOf(mainBuilt);
  const mains = videoLinks(config.app, repository, published, null);
  const videos = (await videosOf(capabilities, repository, built, commit, state.job?.id)).map((video) => {
    const at = published.indexOf(video.video);
    return { ...video, main: at < 0 ? undefined : mains[at] };
  });
  using repo = await openRepository(capabilities, repository);
  if (repo == null) return errorPage(capabilities, request, 404, `there is no repository ${repository}`);
  const read = await repo.readCommit(commit);
  const history = await historyOf(repo, commit);
  const rows = await jobsOf(capabilities, repository, commit);
  const newest = rows.reduce<JobRecord | null | undefined>(
    (latest, row) => (latest == null || row.n > latest.n ? row : latest),
    null,
  );
  const now = capabilities.clock.wall();
  const name = await displayDraftName(capabilities, repository, branch);
  const props = {
    repository,
    name,
    branch,
    commit,
    author: read?.author.name ?? "",
    time: read == null ? "" : isoTime(read.authoredAt * 1000),
    main,
    state: draftState(head, refs, versions),
    version: versions.find((version) => version.draft === branch && version.source === commit)?.number,
    check: state.check,
    builds: await Promise.all(rows.map((row) => jobRowOf(capabilities, row, now))),
    retryable: newest == null || !jobIsActive(newest),
    commits: squashedOf(history, publishBase(versions, history)?.commit, versions),
    videos,
    changes: await changesFor(capabilities, config.app, repository, commit, (video) =>
      draftVideoChangesUrl(repository, branch, video),
    ),
    changesFrom: changesFromOf(versions, history),
    refused,
    behind: await behindOfBuild(capabilities, built),
    site: siteUrl(config.app, repository, commit),
  };
  return page(capabilities, request, "Branch", props, { page: "draft", repository, branch, name });
}

/** The version of main that the build of `commit` is, or null. */
async function versionOfBuild(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  branch: string,
  commit: string,
): Promise<number | null | undefined> {
  if (branch !== "main") return null;
  return (await versionsOfRepository(capabilities, repository)).find((version) => version.commit === commit)?.number;
}

const valueOrNull = <T>(value: T | null | undefined): T | null | undefined => (value == null ? null : value);

/** A job row of a list or a detail page: its row and its time and version. */
async function jobRowOf(capabilities: Capabilities<BindingsCapability>, row: JobRecord, now: number): Promise<JobRow> {
  return {
    id: row.id,
    kind: row.kind,
    project: row.project,
    branch: row.branch,
    commit: row.commit,
    video: valueOrNull(row.video),
    n: row.n,
    state: row.state,
    step: valueOrNull(stepOfRow(row)),
    site: valueOrNull(row.site),
    error: valueOrNull(row.error),
    created_at: row.created_at,
    queued_at: valueOrNull(row.queued_at),
    ended_at: valueOrNull(row.ended_at),
    time: relativeTime(row.created_at, now),
    version: await versionOfBuild(capabilities, row.project, row.branch, row.commit),
  };
}

/** A deployment row: the main build job of a publish, with the draft of its version. */
async function deploymentRowOf(
  capabilities: Capabilities<BindingsCapability>,
  row: JobRecord,
  now: number,
): Promise<DeploymentRow> {
  const job = await jobRowOf(capabilities, row, now);
  const version = (await versionsOfRepository(capabilities, row.project)).find((one) => one.commit === row.commit);
  return { ...job, draft: version?.draft ?? row.branch };
}

/** The page of the builds: every job newest first, or the jobs of a repository when
 * `repository` is given. */
async function buildsPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  request: Request,
  url: URL,
  repository: string | null | undefined,
): Promise<Response> {
  if (repository != null && (await refsOf(capabilities, repository)) == null) {
    return errorPage(capabilities, request, 404, `there is no repository ${repository}`);
  }
  const before = url.searchParams.get("before");
  const archived = repository == null ? new Set(await archivedRepositories(capabilities)) : new Set<string>();
  const rows = (
    await jobs(capabilities, {
      project: repository,
      before: before == null || before === "" ? null : before,
    })
  ).filter((row) => !archived.has(row.project));
  const now = capabilities.clock.wall();
  const listed: JobRow[] = await Promise.all(rows.map((row) => jobRowOf(capabilities, row, now)));
  const props = { builds: listed };
  if (repository == null) return page(capabilities, request, "Builds", { ...props, repository }, { page: "home" });
  return page(capabilities, request, "RepositoryBuilds", { ...props, repository }, { page: "project", repository });
}

/** The page of the deployments: the build jobs of main (one for each publish), newest first, or
 * those of a repository when `repository` is given. */
async function deploymentsPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  request: Request,
  url: URL,
  repository: string | null | undefined,
): Promise<Response> {
  if (repository != null && (await refsOf(capabilities, repository)) == null) {
    return errorPage(capabilities, request, 404, `there is no repository ${repository}`);
  }
  const before = url.searchParams.get("before");
  const archived = repository == null ? new Set(await archivedRepositories(capabilities)) : new Set<string>();
  const rows = (
    await jobs(capabilities, {
      project: repository,
      branch: "main",
      before: before == null || before === "" ? null : before,
    })
  ).filter((row) => !archived.has(row.project));
  const now = capabilities.clock.wall();
  const listed: DeploymentRow[] = await Promise.all(rows.map((row) => deploymentRowOf(capabilities, row, now)));
  const props = { deployments: listed };
  if (repository == null) return page(capabilities, request, "Deployments", { ...props, repository }, { page: "home" });
  return page(
    capabilities,
    request,
    "RepositoryDeployments",
    { ...props, repository },
    { page: "project", repository },
  );
}

/** The page of one job: its state, its steps and times, the step that failed and the errors (R2),
 * its video links, and its version if it is one. */
async function jobPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  request: Request,
  project: string,
  commit: string,
  kind: string,
  n: string,
): Promise<Response> {
  if (!validRepository(project) || kind !== "build") return errorPage(capabilities, request, 404, "not found");
  const row = await jobOf(capabilities, `${project}@${commit}/${kind}/${n}`);
  if (row == null) return errorPage(capabilities, request, 404, "not found");
  if ((await archivedRepository(capabilities, row.project)) != null)
    return errorPage(capabilities, request, 404, "not found");
  const built = await readJob(capabilities, row.id);
  const errors = built != null && "errors" in built ? built.errors : valueOrNull(row.error);
  const videos = await videosOf(capabilities, row.project, built, row.commit, row.id);
  const now = capabilities.clock.wall();
  const detail: JobDetail = {
    ...(await jobRowOf(capabilities, row, now)),
    endedTime: row.ended_at == null ? null : relativeTime(row.ended_at, now),
    errors,
    videos: videos.map(({ video, title, link }): VideoLink => ({ video, title, link })),
    steps: built != null && built.steps != null ? built.steps : null,
  };
  const newest = await newestJob(capabilities, row);
  const props = { job: detail, retryable: newest == null || !jobIsActive(newest) };
  return page(capabilities, request, "Job", props, { page: "build", job: row });
}

/** The History tab of a repository: its versions, newest first, each with what it changed in one
 * line. */
async function historyPage(capabilities: Capabilities<BindingsCapability>, request: Request, repository: string) {
  const config = settings(capabilities.bindings);
  const refs = await refsOf(capabilities, repository);
  if (refs == null) return errorPage(capabilities, request, 404, `there is no repository ${repository}`);
  const versions = await versionsAt(capabilities, repository, refs.find(({ name }) => name === "main")?.commit);
  const rows: VersionRow[] = await Promise.all(
    versions.map(async (version) => {
      const changes = await changesFor(capabilities, config.app, repository, version.commit, () => null);
      return { ...version, summary: changes == null ? null : changesLine(changes) };
    }),
  );
  return page(capabilities, request, "History", { repository, versions: rows }, { page: "project", repository });
}

/** The page of one version: who published it, from which draft, what it squashed, its videos, and
 * what it changed from the version before it. */
async function versionPage(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  repository: string,
  numberText: string,
): Promise<Response> {
  const config = settings(capabilities.bindings);
  if (!/^[1-9]\d*$/.test(numberText)) return errorPage(capabilities, request, 404, "not found");
  const versions = await versionsOfRepository(capabilities, repository);
  let version: Version | null | undefined = versions.find(({ number }) => number === Number(numberText));
  if (version == null) {
    // The cache can be behind git (KV is eventually consistent), for example right after the
    // first publish. A miss reads main from git, fills the cache, and looks again.
    version = (await versionsFromGit(capabilities, repository)).find(({ number }) => number === Number(numberText));
  }
  if (version == null) return errorPage(capabilities, request, 404, `${repository} has no version ${numberText}`);
  const state = await stateOf(capabilities, repository, version.commit);
  const videos = await videosOf(capabilities, repository, state.built, version.commit, state.job?.id);
  const props = {
    repository,
    version,
    check: state.check,
    videos: videos.map(({ video, title, link }): VideoLink => ({ video, title, link })),
    changes: await changesFor(capabilities, config.app, repository, version.commit, (video) =>
      versionVideoChangesUrl(repository, version.number, video),
    ),
  };
  return page(capabilities, request, "Version", props, { page: "version", repository, version: version.number });
}

/** The page of the diff of one video of a draft. */
async function draftVideoDiffPage(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  repository: string,
  branch: string,
  videoId: string,
): Promise<Response> {
  const config = settings(capabilities.bindings);
  const refs = await cachedRefs(capabilities, repository);
  if (refs == null) return errorPage(capabilities, request, 404, `there is no repository ${repository}`);
  const head = refs.heads.find(({ name }) => name === branch);
  if (head == null) return errorPage(capabilities, request, 404, `${repository} has no draft ${branch}`);
  using repo = await openRepository(capabilities, repository);
  if (repo == null) return errorPage(capabilities, request, 404, `there is no repository ${repository}`);
  const history = await historyOf(repo, head.commit);
  const versions = await versionsAt(capabilities, repository, refs.heads.find(({ name }) => name === "main")?.commit);
  const published = publishBase(versions, history);
  const changes = await changesFor(capabilities, config.app, repository, head.commit, (video) =>
    draftVideoChangesUrl(repository, branch, video),
  );
  if (changes == null) return errorPage(capabilities, request, 404, "the changes show when the build passes");
  const video = changes.videos.find(({ id }) => id === videoId);
  if (video == null) return errorPage(capabilities, request, 404, `this draft has no video ${videoId}`);
  const state = await stateOf(capabilities, repository, head.commit);
  const href = draftVideoChangesUrl(repository, branch, videoId);
  const draftName = await displayDraftName(capabilities, repository, branch);
  return page(
    capabilities,
    request,
    "VideoDiff",
    {
      repository,
      video,
      changes,
      check: state.check,
      from: {
        label: "In the draft",
        name: draftName,
        href: branchUrl(repository, branch),
      },
      base: published == null ? "nothing" : `version ${String(published.version.number)}`,
    },
    { page: "video-diff", repository, title: video.title, href },
  );
}

/** The page of the diff of one video of a version. */
async function versionVideoDiffPage(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  repository: string,
  numberText: string,
  videoId: string,
): Promise<Response> {
  const config = settings(capabilities.bindings);
  if (!/^[1-9]\d*$/.test(numberText)) return errorPage(capabilities, request, 404, "not found");
  const versions = await versionsOfRepository(capabilities, repository);
  let version: Version | null | undefined = versions.find(({ number }) => number === Number(numberText));
  if (version == null) {
    version = (await versionsFromGit(capabilities, repository)).find(({ number }) => number === Number(numberText));
  }
  if (version == null) return errorPage(capabilities, request, 404, `${repository} has no version ${numberText}`);
  const changes = await changesFor(capabilities, config.app, repository, version.commit, (video) =>
    versionVideoChangesUrl(repository, version.number, video),
  );
  if (changes == null) return errorPage(capabilities, request, 404, "the changes show when the build passes");
  const video = changes.videos.find(({ id }) => id === videoId);
  if (video == null) return errorPage(capabilities, request, 404, `this version has no video ${videoId}`);
  const state = await stateOf(capabilities, repository, version.commit);
  const href = versionVideoChangesUrl(repository, version.number, videoId);
  return page(
    capabilities,
    request,
    "VideoDiff",
    {
      repository,
      video,
      changes,
      check: state.check,
      from: {
        label: "In version",
        name: String(version.number),
        href: versionUrl(repository, version.number),
      },
      base: version.number === 1 ? "nothing" : `version ${String(version.number - 1)}`,
    },
    { page: "video-diff", repository, title: video.title, href },
  );
}

/** Closes a draft: the archive ref `refs/archive/<draft>/closed-<unix seconds>` at its head. Its
 * own ref does not move. Nothing when it is closed already. */
async function closeDraft(
  capabilities: Capabilities<FetchCapability | WallClockCapability | BindingsCapability>,
  repository: string,
  draft: string,
  commit: string,
): Promise<string | null | undefined> {
  const refs = await cachedRefs(capabilities, repository);
  const head = refs?.heads.find(({ name }) => name === draft);
  if (refs == null || head == null) return `${repository} has no draft ${draft}`;
  if (head.commit !== commit) return `the draft ${draft} moved: load its page again`;
  const versions = await versionsAt(capabilities, repository, refs.heads.find(({ name }) => name === "main")?.commit);
  if (draftState(head, refs, versions) === "closed") return null;
  using repo = await openRepository(capabilities, repository);
  if (repo == null) return `there is no repository ${repository}`;
  const seconds = Math.floor(capabilities.clock.wall() / 1000);
  const ref = archiveRef(draft, "closed", seconds);
  const token = await repo.createToken("write", 60);
  const refused = await pushRefs(
    capabilities,
    (await repo.info()).remote,
    { username: "x", password: password(token) },
    [{ ref, old: null, next: commit }],
    null,
  );
  await repo.revokeToken(token.id);
  if (refused.length > 0) return `the draft ${draft} could not be closed: close it again`;
  await refMoved(capabilities, repository, ref, commit, isoTime(seconds * 1000));
  return null;
}

/** The page of the code browser: the Kumo Artifacts block at a ref and a path of the repository. */
async function codePage(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  url: URL,
  repository: string,
  kind: "tree" | "blob",
  tail: string | null | undefined,
): Promise<Response> {
  const refs = await refsOf(capabilities, repository);
  if (refs == null) return errorPage(capabilities, request, 404, `there is no repository ${repository}`);
  const decoded = tail == null ? "" : decodePath(tail);
  if (decoded == null) return errorPage(capabilities, request, 404, "not a path");
  const { ref, path } = splitCodePath(
    decoded,
    refs.map(({ name }) => name),
  );
  if (kind === "blob" && path === "")
    return errorPage(capabilities, request, 404, `${repository} has no file at ${ref}`);
  const commits = kind === "tree" && url.searchParams.get("tab") === "commits";
  const commit = commits ? url.searchParams.get("commit") : null;
  const slash = path.lastIndexOf("/");
  const location: CodeLocation = commits
    ? { repo: repository, ref, tab: "commits", ...(commit == null || commit === "" ? {} : { commit }) }
    : kind === "blob"
      ? { repo: repository, ref, tab: "files", path: slash < 0 ? "" : path.slice(0, slash), file: path }
      : { repo: repository, ref, tab: "files", path, file: null };
  const props = { repository, location };
  return page(capabilities, request, "Code", props, { page: "project", repository });
}

/** The routes of the web app, or null when the path is none of them. */
export async function web(
  capabilities: Capabilities<FetchCapability | WallClockCapability | BindingsCapability>,
  request: Request,
): Promise<Response | null | undefined> {
  const config = settings(capabilities.bindings);
  const url = new URL(request.url);
  const { pathname } = url;
  if (pathname === "/login") return login(capabilities, url);
  if (pathname === "/callback") {
    return webSignIn(request, url) ? callback(capabilities, request, url) : clientCallback(capabilities, request, url);
  }
  if (pathname === "/signed-out") return signedOut(capabilities);
  if (pathname.startsWith(`${API}/`)) {
    const named = /^\/api\/artifacts\/namespaces\/[^/]+\/repos\/([^/]+)/.exec(pathname)?.[1];
    const name = named == null ? null : decodePath(named);
    if (name != null && (await archivedRepository(capabilities, name)) != null) return text(404, "not found");
    return artifactsHandler(capabilities)(request);
  }
  const buildRoute = /^\/builds(?:\/([^/]+))?$/.exec(pathname);
  const deploymentRoute = /^\/deployments(?:\/([^/]+))?$/.exec(pathname);
  const jobRoute =
    /^\/(?:repositories|projects)\/([^/]+)\/jobs\/([0-9a-f]{40})\/([^/]+)\/([1-9]\d*)(?:\/(retry))?$/.exec(pathname);
  const repositoryRoute =
    /^\/projects(?:\/([^/]+)(?:\/(drafts|tree|blob|builds|deployments|commits|commit|history|versions)(?:\/(.+))?)?)?$/.exec(
      pathname,
    );
  const app =
    pathname === "/" ||
    pathname === "/logout" ||
    pathname === "/preferences" ||
    pathname === "/projects" ||
    pathname.startsWith("/projects/") ||
    pathname.startsWith("/builds") ||
    pathname.startsWith("/deployments") ||
    pathname.startsWith("/repositories/") ||
    pathname.startsWith("/stills/") ||
    pathname.startsWith("/r/");
  if (!app) return null;
  const method = request.method;
  const builtRoute = /^\/r\/([^/]+)\/(?:@([0-9a-f]{40})\/)?(.*)$/.exec(pathname);
  if (builtRoute?.[1] != null && (await archivedRepository(capabilities, builtRoute[1])) != null) {
    return errorPage(capabilities, request, 404, `the repository ${builtRoute[1]} is archived`);
  }
  if ((await levelOf(capabilities, request)) == null) {
    return away(request, `/login?next=${encodeURIComponent(pathname)}`);
  }
  if (builtRoute?.[1] != null) {
    if (method !== "GET" && method !== "HEAD") return errorPage(capabilities, request, 405, "get a video with GET");
    return videoLinkPage(capabilities, request, builtRoute[1], builtRoute[2], builtRoute[3] ?? "");
  }
  const stillRoute = /^\/stills\/([^/]+)\/([^/]+)$/.exec(pathname);
  if (stillRoute?.[1] != null && stillRoute[2] != null) {
    if (method !== "GET" && method !== "HEAD") return errorPage(capabilities, request, 405, "get a thumbnail with GET");
    return stillPage(capabilities, request, stillRoute[1], stillRoute[2]);
  }
  // An action comes from a page of the app: a cookie of another site's request does nothing.
  if (method !== "GET" && method !== "HEAD" && request.headers.get("Origin") !== config.app.origin) {
    return errorPage(capabilities, request, 403, "an action of the web app comes from its own pages");
  }
  if (pathname === "/preferences") {
    return updatePreferences(capabilities, request, config.app.origin, sessionUser(request), (status, message) =>
      errorPage(capabilities, request, status, message),
    );
  }
  if (jobRoute != null) {
    const project = decodePath(jobRoute[1] ?? "");
    if (project == null) return errorPage(capabilities, request, 404, "not found");
    const commit = jobRoute[2] ?? "";
    const kind = jobRoute[3] ?? "";
    const n = jobRoute[4] ?? "";
    if (jobRoute[5] != null) {
      if (method !== "POST") return errorPage(capabilities, request, 405, "retry a job with POST");
      const bodyType = request.headers.get("content-type") ?? "";
      const fields = bodyType.includes("application/json")
        ? await actionFields(request, ["redirect"])
        : new Map<string, string>();
      const existing = await jobOf(capabilities, `${project}@${commit}/${kind}/${n}`);
      if (existing == null || (await archivedRepository(capabilities, existing.project)) != null) {
        return errorPage(capabilities, request, 404, "not found");
      }
      const result = await retryJob(capabilities, existing.id, sessionUser(request));
      if ("refused" in result) return errorPage(capabilities, request, 409, result.refused);
      if (fields.get("redirect") === "commit") return redirect(commitUrl(result.job.project, result.job.commit));
      return redirect(jobUrl(result.job.project, result.job.commit, result.job.kind, result.job.n));
    }
    if (method !== "GET" && method !== "HEAD") return errorPage(capabilities, request, 405, "get a job with GET");
    return jobPage(capabilities, request, project, commit, kind, n);
  }
  if (pathname === "/logout")
    return method === "POST"
      ? logout(capabilities, request)
      : errorPage(capabilities, request, 405, "sign out with POST");
  if (pathname === "/") {
    return method === "GET"
      ? videosPage(capabilities, request, {})
      : errorPage(capabilities, request, 405, "not an action of the web app");
  }
  if (pathname === "/projects") {
    if (method === "POST") {
      const fields = await actionFields(request, ["name"]);
      const name = fields.get("name") ?? "";
      if (!validRepository(name)) return videosPage(capabilities, request, { name: REPOSITORY_RULE });
      if ((await archivedRepository(capabilities, name)) != null) {
        return videosPage(capabilities, request, { name: `the repository ${name} is archived` });
      }
      using existing = await openRepository(capabilities, name);
      if (existing == null) {
        using repo = await makeRepository(capabilities, name);
        await forgetRepository(capabilities, name);
      }
      return redirect(repositoryUrl(name));
    }
    return errorPage(capabilities, request, 405, "not an action of the web app");
  }
  if (buildRoute != null) {
    if (method !== "GET") return errorPage(capabilities, request, 405, "not an action of the web app");
    if (buildRoute[1] != null) return errorPage(capabilities, request, 404, "not found");
    return buildsPage(capabilities, request, url, null);
  }
  if (deploymentRoute != null) {
    if (method !== "GET") return errorPage(capabilities, request, 405, "not an action of the web app");
    if (deploymentRoute[1] != null) return errorPage(capabilities, request, 404, "not found");
    return deploymentsPage(capabilities, request, url, null);
  }
  const repository = repositoryRoute?.[1];
  if (repository == null) return errorPage(capabilities, request, 404, "not found");
  if (!validRepository(repository)) return errorPage(capabilities, request, 404, REPOSITORY_RULE);
  const section = repositoryRoute?.[2];
  const tail = repositoryRoute?.[3];
  if ((await archivedRepository(capabilities, repository)) != null) {
    if (method === "POST" && section === "drafts" && tail != null) {
      return errorPage(capabilities, request, 403, `the repository ${repository} is archived`);
    }
    return errorPage(capabilities, request, 404, `there is no repository ${repository}`);
  }
  if (section == null) {
    if (method === "GET") return mainPage(capabilities, request, repository);
    if (method === "DELETE") {
      await archiveRepository(capabilities, repository, sessionUser(request));
      return redirect("/");
    }
    return errorPage(capabilities, request, 405, "not an action of the web app");
  }
  if (section === "tree" || section === "blob") {
    if (method !== "GET") return errorPage(capabilities, request, 405, "not an action of the web app");
    return codePage(capabilities, request, url, repository, section, tail);
  }
  if (section === "builds") {
    if (tail != null) return errorPage(capabilities, request, 404, "not found");
    if (method !== "GET") return errorPage(capabilities, request, 405, "not an action of the web app");
    return buildsPage(capabilities, request, url, repository);
  }
  if (section === "deployments") {
    if (tail != null) return errorPage(capabilities, request, 404, "not found");
    if (method !== "GET") return errorPage(capabilities, request, 405, "not an action of the web app");
    return deploymentsPage(capabilities, request, url, repository);
  }
  if (section === "history") {
    if (method !== "GET") return errorPage(capabilities, request, 405, "not an action of the web app");
    if (tail == null) return historyPage(capabilities, request, repository);
    return versionPage(capabilities, request, repository, tail);
  }
  if (section === "versions") {
    if (method !== "GET") return errorPage(capabilities, request, 405, "not an action of the web app");
    const parts = tail == null ? null : /^([1-9]\d*)\/changes\/([^/]+)$/.exec(tail);
    if (parts?.[1] == null || parts[2] == null) return errorPage(capabilities, request, 404, "not found");
    const video = decodePath(parts[2]);
    if (video == null) return errorPage(capabilities, request, 404, "not found");
    return versionVideoDiffPage(capabilities, request, repository, parts[1], video);
  }
  if (section === "drafts" && tail != null) {
    const parts = /^(.*)\/changes\/([^/]+)$/.exec(tail);
    if (parts?.[1] != null && parts[2] != null) {
      if (method !== "GET") return errorPage(capabilities, request, 405, "not an action of the web app");
      const branch = decodePath(parts[1]);
      const video = decodePath(parts[2]);
      if (branch == null || video == null) return errorPage(capabilities, request, 404, "not a branch");
      if (branch === "main") return redirect(repositoryUrl(repository));
      return draftVideoDiffPage(capabilities, request, repository, branch, video);
    }
  }
  if (section === "commits") {
    if (tail == null) return errorPage(capabilities, request, 404, "not found");
    if (method !== "GET") return errorPage(capabilities, request, 405, "not an action of the web app");
    const branch = decodePath(tail);
    if (branch == null) return errorPage(capabilities, request, 404, "not a branch");
    return commitsPage(capabilities, request, url, repository, branch);
  }
  if (section === "commit") {
    if (tail == null) return errorPage(capabilities, request, 404, "not found");
    if (method !== "GET") return errorPage(capabilities, request, 405, "not an action of the web app");
    const sha = decodePath(tail);
    if (sha == null) return errorPage(capabilities, request, 404, "not found");
    return commitPage(capabilities, request, repository, sha);
  }
  if (tail == null) {
    return method === "GET"
      ? branchesPage(capabilities, request, repository)
      : errorPage(capabilities, request, 405, "not an action of the web app");
  }
  const branch = decodePath(tail);
  if (branch == null) return errorPage(capabilities, request, 404, "not a branch");
  if (branch === "main") return redirect(repositoryUrl(repository));
  if (method === "GET") return branchPage(capabilities, request, repository, branch, null);
  if (method === "POST") {
    // Rename, Publish (it accepts the draft) or Close. Only Publish moves main (the MCP tool
    // publish too). Publish gives the version the name of the draft.
    const fields = await actionFields(request, ["action", "commit", "name"]);
    const action = fields.get("action") ?? "";
    if (action === "rename") {
      const next = cleanDraftName(fields.get("name") ?? "");
      if (next === "") return errorPage(capabilities, request, 400, "a draft needs a name");
      const refs = await cachedRefs(capabilities, repository);
      if (refs == null || !refs.heads.some((head) => head.name === branch)) {
        return errorPage(capabilities, request, 404, `${repository} has no draft ${branch}`);
      }
      await renameDraft(capabilities, repository, branch, next);
      return redirect(branchUrl(repository, branch));
    }
    const commit = fields.get("commit") ?? "";
    if (!/^[0-9a-f]{40}$/.test(commit))
      return errorPage(capabilities, request, 400, "Publish and Close need the whole commit id");
    if (action === "close") {
      const refused = await closeDraft(capabilities, repository, branch, commit);
      if (refused != null) return branchPage(capabilities, request, repository, branch, refused);
      return redirect(draftsUrl(repository));
    }
    if (action !== "publish")
      return errorPage(capabilities, request, 400, "an action of a draft is publish, close or rename");
    const result = await capabilities.bindings.PUBLISHER.getByName(`publish:${repository}`).publish(
      repository,
      branch,
      commit,
      sessionUser(request),
    );
    if ("refused" in result)
      return branchPage(capabilities, request, repository, branch, `publish refused: ${result.refused}`);
    return redirect(versionUrl(repository, result.version.number));
  }
  return errorPage(capabilities, request, 405, "not an action of the web app");
}
