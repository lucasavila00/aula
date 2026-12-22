// The web app of the app's origin: each page and action needs a session, else the browser goes to
// /login. A signed-in person is a writer: they see the published videos of every project and its
// series, the drafts, what a draft changes, and publish it. With code mode on they also see
// the code and the builds. The agent writes every change; the web app writes no video. Only
// levelOf (session.ts) tells a signed-in person from no session.
//
// `cloudApp` of aula-cloud-core declares each page and action; `server` (aula-inertia) has one
// handler for each of them. A page handler reads its data and gives the props of its React
// component (aula-cloud-client's pages.tsx). An action handler (create, archive, rename, Publish,
// Close, Retry, code mode, sign out) does the work and gives a reply. The git views are
// Cloudflare's: the handler of @cloudflare/artifacts at /api/artifacts/ serves the reads of the
// Kumo block and of its hooks, and only to a signed-in person (session.ts). Nothing writes
// through it.
//
// The pages of the domains: Projects (the home page and each project, with its Drafts and its
// History), Builds (code mode) and Video (the page of a video link: the app's top bar, then
// the video in a frame of the media origin). The History of a project is main in git (ADR 31):
// its versions, and what each changed. A build link goes to its project, its draft and, if it is
// a version, the version. Every page has the top bar (bar.ts).

import type { Capabilities } from "@beff/diy";
import { type AuthorizeRule, createArtifactsHandler } from "@cloudflare/artifacts/server";
import {
  ARTIFACTS_API,
  changesLine,
  cloudApp,
  COMMITS_PER_PAGE,
  libraryArtifactsPath,
  splitCodePath,
  stillUrl,
  videoAt,
  videoLinks,
  type BranchesProps,
  type BranchProps,
  type BranchRow,
  type BuildsProps,
  type TabVideo,
  type TabVideos,
  type Check,
  type CodeLocation,
  type CodeProps,
  type CommitDetail,
  type CommitProps,
  type CommitRow,
  type CommitsProps,
  type DeploymentRow,
  type DeploymentsProps,
  type HistoryProps,
  type PageView,
  type PipelineDetail,
  type PipelineKind,
  type PipelineProps,
  type PipelineRow,
  type Published,
  type RepositoryBuildsProps,
  type RepositoryDeploymentsProps,
  type RepositoryProps,
  type RepositoryRow,
  type Version,
  type VersionProps,
  type VersionRow,
  type Video,
  type VideoDiffProps,
  type VideoLink,
  type VideoProps,
  type VideosProps,
} from "aula-cloud-core";
import type { RunStorageCapability } from "aula-engine/run-storage";
import { away, createServer, failure, pageAt, redirect, type Reply } from "aula-inertia/server";

import { barOf, type DraftOfVideo, videoBar } from "./bar.ts";
import { behindOfSite } from "./behind.ts";
import { getPipelineFileMemoized, getSnapshotMemoized, readPipeline, readThumbnail, retryPipeline } from "./build.ts";
import { cacheControl } from "./cache-control.ts";
import {
  archiveRef,
  draftState,
  forgetRepository,
  getRefsMemoized,
  getVersionsMemoized,
  mainIn,
  mainOf,
  refMoved,
  refsOf,
  versionsAt,
  versionsFromGit,
} from "./cache.ts";
import {
  type BindingsCapability,
  type FetchCapability,
  type WallClockCapability,
  isoTime,
  parseTime,
} from "./capabilities.ts";
import { changesFor } from "./changes-for.ts";
import { displayDraftName, draftNamesOf, renameDraft } from "./drafts.ts";
import { decodePath, settings, text } from "./env.ts";
import { cloudVersion, document } from "./inertia.ts";
import { mediaUrl } from "./media-auth.ts";
import { cleanName, displayNameOf } from "./names.ts";
import {
  archiveRepository,
  archivedRepository,
  currentOf,
  currentPipeline,
  getArchivedRepositoriesMemoized,
  getPipelinesMemoized,
  newestPassedOfBranch,
  pipelineIsActive,
  pipelineOf,
  stepsOf,
  pipelines,
  pipelinesOfCommits,
  newestPipeline,
  type PipelineRecord,
} from "./records.ts";
import {
  getHistoryMemoized,
  getRepositoryIdsMemoized,
  getRepositoryMemoized,
  makeRepository,
  password,
  pushRefs,
  REPOSITORY_RULE,
  repository as openRepository,
  validRepository,
} from "./repos.ts";
import { setCodeMode } from "./preferences.ts";
import { getRepositoryNamesMemoized, nameRepository } from "./repository-names.ts";
import { levelOf, login, logout, sessionUser, signedOut } from "./session.ts";
import { getSiteMemoized, readSite, type Site } from "./site.ts";
import { squashedOf } from "./squash.ts";

/** The capabilities of the web app. The pages read with the lazies (`get<Name>Memoized`). The
 * actions write, so they call the functions without `runStorage`. */
type Allowed = FetchCapability | WallClockCapability | BindingsCapability | RunStorageCapability;

/** The namespace of the binding ARTIFACTS, as the handler and the block name it. */
const NAMESPACE = "default";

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
    basePath: ARTIFACTS_API,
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

/** The step that the pages show for a pipeline that is not ended. */
const stepOfRow = (row: PipelineRecord): string | null | undefined =>
  row.state === "accepted" ? "Not started" : row.state === "queued" ? "In the queue" : row.step;

/** The state of a pipeline as the check of a commit, a draft or a version: `none` for a commit with no
 * pipeline. */
const checkOfRow = (row: PipelineRecord | null | undefined, errors?: string | null | undefined): Check => {
  if (row == null) return { state: "none" };
  if (row.state === "passed") return { state: "passed" };
  if (row.state === "failed" || row.state === "refused" || row.state === "stopped") {
    return { state: row.state, errors: errors ?? row.error ?? "" };
  }
  const step = stepOfRow(row);
  return { state: "building", ...(step == null || step === "" ? {} : { step }) };
};

/** The pipeline that the pages show of the pipelines of a commit: the newest build that passed, or
 * else the newest build. */
const shownOf = (rows: readonly PipelineRecord[]): PipelineRecord | null | undefined =>
  currentOf(rows) ?? rows.find((row) => row.kind === "build");

/** The check of the pipelines of a commit. Only a build that failed needs its result: the errors. */
async function checkOf(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  rows: readonly PipelineRecord[],
): Promise<Check> {
  const shown = shownOf(rows);
  if (shown == null || shown.state === "passed" || pipelineIsActive(shown)) return checkOfRow(shown);
  const built = await getPipelineFileMemoized(capabilities, shown.id);
  return checkOfRow(shown, built != null && "errors" in built ? built.errors : null);
}

/** The check of a commit. */
async function checkOfCommit(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
  commit: string,
): Promise<Check> {
  return checkOf(capabilities, await getPipelinesMemoized(capabilities, repository, commit));
}

/** The site of a pipeline that passed, or null. */
async function siteOf(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  pipeline: PipelineRecord | null | undefined,
): Promise<Site | null | undefined> {
  return pipeline?.site == null ? null : getSiteMemoized(capabilities, pipeline.site);
}

/** The videos of a pipeline that passed, with the title, the description and the chapters that the
 * metadata file of its build gave (the site record), and their links: of the commit, or of main
 * (published) when `commit` is null. Any other pipeline has none. */
async function videosOf(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
  pipeline: PipelineRecord | null | undefined,
  commit: string | null | undefined,
): Promise<Video[]> {
  if (pipeline?.site == null) return [];
  const [built, site] = await Promise.all([
    getPipelineFileMemoized(capabilities, pipeline.id),
    getSiteMemoized(capabilities, pipeline.site),
  ]);
  if (built == null || "errors" in built) return [];
  const links = videoLinks(settings(capabilities.bindings).app, repository, built.videos, commit);
  return built.videos.map((video, at): Video => {
    const known = site?.videos.find((one) => one.id === video);
    if (known == null) throw new Error(`the site ${built.site} has no video ${video}`);
    const { title, description, chapters, thumbnail } = known;
    return { video, title, description, chapters, link: links[at] ?? "", still: stillUrl(repository, thumbnail) };
  });
}

/** The published videos of a repository: `pipeline`, the build of its main, by series (its site list). */
async function publishedOf(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
  pipeline: PipelineRecord | null | undefined,
): Promise<Published> {
  if (pipeline == null) return { kind: "series", series: [] };
  const [built, videos, site] = await Promise.all([
    getPipelineFileMemoized(capabilities, pipeline.id),
    videosOf(capabilities, repository, pipeline, null),
    siteOf(capabilities, pipeline),
  ]);
  if (built == null || "errors" in built) return { kind: "series", series: [] };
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

/** The whole seconds from `started` to `ended`, or null when the step has not both. */
const stageSeconds = (
  started: string | null | undefined,
  ended: string | null | undefined,
): number | null | undefined => {
  if (started == null || ended == null) return null;
  const ms = parseTime(ended) - parseTime(started);
  return Number.isNaN(ms) ? null : Math.round(ms / 1000);
};

const valueOrNull = <T>(value: T | null | undefined): T | null | undefined => (value == null ? null : value);

/** The version of main that the build of `commit` is, or null. */
async function versionOfBuild(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
  branch: string,
  commit: string,
): Promise<number | null | undefined> {
  if (branch !== "main") return null;
  return (await getVersionsMemoized(capabilities, repository)).find((version) => version.commit === commit)?.number;
}

/** A pipeline row of a list or a detail page: its row, the name of its project (`names`: the names
 * of the repositories by id), its time and its version. */
async function pipelineRowOf(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  row: PipelineRecord,
  names: ReadonlyMap<string, string>,
  now: number,
): Promise<PipelineRow> {
  return {
    id: row.id,
    kind: row.kind,
    project: row.repository,
    projectName: displayNameOf(names, row.repository),
    branch: row.branch,
    commit: row.commit,
    video: null,
    n: row.n,
    state: row.state,
    step: valueOrNull(stepOfRow(row)),
    site: valueOrNull(row.site),
    error: valueOrNull(row.error),
    created_at: row.created_at,
    queued_at: valueOrNull(row.queued_at),
    ended_at: valueOrNull(row.ended_at),
    time: relativeTime(row.created_at, now),
    version: await versionOfBuild(capabilities, row.repository, row.branch, row.commit),
  };
}

/** A deployment row: the main build pipeline of a publish, with the draft of its version. */
async function deploymentRowOf(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  row: PipelineRecord,
  names: ReadonlyMap<string, string>,
  now: number,
): Promise<DeploymentRow> {
  const [pipeline, versions] = await Promise.all([
    pipelineRowOf(capabilities, row, names, now),
    getVersionsMemoized(capabilities, row.repository),
  ]);
  const version = versions.find((one) => one.commit === row.commit);
  return { ...pipeline, draft: version?.draft ?? row.branch };
}

/** The heading of Changes of a draft: "version 3", or "nothing" when the draft has no published
 * base. */
function changesFromOf(versions: readonly Version[], commit: string | null | undefined): string {
  const base = versions.find((version) => version.commit === commit);
  return base == null ? "nothing" : `version ${String(base.number)}`;
}

/** Closes a draft: the archive ref `refs/archive/<draft>/closed-<unix seconds>` at its head. Its
 * own ref does not move. Nothing when it is closed already. */
async function closeDraft(
  capabilities: Capabilities<FetchCapability | WallClockCapability | BindingsCapability>,
  repository: string,
  draft: string,
  commit: string,
): Promise<string | null | undefined> {
  const refs = await refsOf(capabilities, repository);
  const head = refs?.heads.find(({ name }) => name === draft);
  if (refs == null || head == null) return "the project has no such draft";
  if (head.commit !== commit) return "the draft moved: load its page again";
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
  if (refused.length > 0) return "the draft could not be closed: close it again";
  await refMoved(capabilities, repository, ref, commit, isoTime(seconds * 1000));
  return null;
}

/** The refusal of a page of an archived repository. A page sends it with its first requests, and
 * reads it before their answers. The page checks the name (`validRepository`) before it sends them. */
async function archivedPage(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
): Promise<Reply | null | undefined> {
  const archived = await getArchivedRepositoriesMemoized(capabilities);
  return archived.includes(repository) ? failure(404, `there is no repository ${repository}`) : null;
}

/** The refusal of an action on a repository: not a valid name, or archived. */
async function refusedRepository(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
): Promise<Reply | null | undefined> {
  if (!validRepository(repository)) return failure(404, REPOSITORY_RULE);
  if ((await archivedRepository(capabilities, repository)) != null) {
    return failure(404, `there is no repository ${repository}`);
  }
  return null;
}

/** The refusal of an action on a draft of a repository: not a valid name, or archived. */
async function refusedDraftAction(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  branch: string,
): Promise<Reply | null | undefined> {
  if (!validRepository(repository)) return failure(404, REPOSITORY_RULE);
  if ((await archivedRepository(capabilities, repository)) != null) {
    return failure(403, `the repository ${repository} is archived`);
  }
  if (branch === "main") return failure(400, "main is not a draft: publish a draft");
  return null;
}

const projectHref = (repository: string): string =>
  cloudApp.href({ to: "/projects/{repository}", params: { repository } });

const draftHref = (repository: string, branch: string): string =>
  cloudApp.href({ to: "/projects/{repository}/drafts/{...branch}", params: { repository, branch } });

const versionHref = (repository: string, version: number): string =>
  cloudApp.href({ to: "/projects/{repository}/history/{version}", params: { repository, version } });

const draftChangesHref = (repository: string, branch: string, video: string): string =>
  cloudApp.href({ to: "/projects/{repository}/changes/{video}/{...branch}", params: { repository, video, branch } });

const versionChangesHref = (repository: string, version: number, video: string): string =>
  cloudApp.href({
    to: "/projects/{repository}/history/{version}/changes/{video}",
    params: { repository, version, video },
  });

/** The published videos of each repository that is not archived: the videos of the build of its main. */
async function publishedRepositories(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
): Promise<RepositoryRow[]> {
  const [names, archived, ids] = await Promise.all([
    getRepositoryNamesMemoized(capabilities),
    getArchivedRepositoriesMemoized(capabilities),
    getRepositoryIdsMemoized(capabilities),
  ]);
  const shown = await Promise.all(
    ids
      .filter((id) => !archived.includes(id))
      .map(async (repository) => ({ repository, main: await mainOf(capabilities, repository) })),
  );
  const mains = shown.flatMap(({ repository, main }) => (main == null ? [] : [{ repository, commit: main }]));
  const builds = await pipelinesOfCommits(capabilities, mains);
  const current = new Map(mains.map(({ repository }, at) => [repository, currentOf(builds[at] ?? [])]));
  return Promise.all(
    shown.map(async ({ repository }) => ({
      repository,
      name: displayNameOf(names, repository),
      ...(await publishedOf(capabilities, repository, current.get(repository))),
    })),
  );
}

/** The page of the published videos of each repository. */
async function videosPage(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  request: Request,
  errors: VideosProps["errors"],
): Promise<VideosProps> {
  const [bar, repositories] = await Promise.all([
    barOf(capabilities, request, { page: "home" }),
    publishedRepositories(capabilities),
  ]);
  return { bar, app: settings(capabilities.bindings).app.origin, repositories, errors };
}

/** The published videos of one repository. */
async function publishedOfMain(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
): Promise<Published> {
  const main = mainIn(await getRefsMemoized(capabilities, repository));
  const pipeline = main == null ? null : await currentPipeline(capabilities, repository, main);
  return publishedOf(capabilities, repository, pipeline);
}

/** The page of a repository: the published videos of its main, by series. */
async function mainPage(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  request: Request,
  repository: string,
): Promise<RepositoryProps | Reply> {
  if (!validRepository(repository)) return failure(404, REPOSITORY_RULE);
  const [archived, refs, published, names, bar] = await Promise.all([
    archivedPage(capabilities, repository),
    getRefsMemoized(capabilities, repository),
    publishedOfMain(capabilities, repository),
    getRepositoryNamesMemoized(capabilities),
    barOf(capabilities, request, { page: "repository", repository }),
  ]);
  if (archived != null) return archived;
  if (refs == null) return failure(404, `there is no repository ${repository}`);
  return {
    bar,
    repository,
    repositoryName: displayNameOf(names, repository),
    connector: `${settings(capabilities.bindings).app.origin}/mcp`,
    hasDraft: refs.heads.some(({ name }) => name !== "main"),
    kind: published.kind,
    series: published.series,
  };
}

/** The draft whose commit `pipeline` built, or null for a commit of main. */
async function draftOfVideo(
  capabilities: Capabilities<BindingsCapability>,
  { repository, branch }: PipelineRecord,
): Promise<DraftOfVideo | null | undefined> {
  return branch === "main" ? null : { branch, name: await displayDraftName(capabilities, repository, branch) };
}

/** The page of a video link: /r/<repository>/@<commit>/<video>/ plays the build of a commit,
 * /r/<repository>/<video>/ the build of main, and /r/<repository>/@<commit>/ the site root of that
 * build. The page is the app's: the top bar, then the site in a frame of the media origin with a
 * single-use grant for the signed-in user. `start` is the second where the video starts. `web`
 * refuses a link of an archived repository before this page. */
async function videoLinkPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability | RunStorageCapability>,
  request: Request,
  link: string,
  start: number | null | undefined,
): Promise<VideoProps | Reply> {
  const parts = /^([^/]+)\/(?:@([0-9a-f]{40})\/)?(.*)$/.exec(link);
  const repository = parts?.[1];
  if (repository == null) return failure(404, "no video at this link");
  const commit = parts?.[2];
  const path = parts?.[3] ?? "";
  const video = path.replace(/\/$/, "");
  if (path !== "" && !path.endsWith("/")) return failure(404, "no video at this link");
  if (!validRepository(repository)) return failure(404, REPOSITORY_RULE);
  const at = commit ?? (await mainOf(capabilities, repository));
  if (at == null) return failure(404, `${repository} has no published video`);
  const current = await currentPipeline(capabilities, repository, at);
  if (current == null) return failure(404, "the video has no build yet");
  const [build, site, draft] = await Promise.all([
    readPipeline(capabilities, current.id),
    current.site == null ? null : readSite(capabilities, current.site),
    commit == null ? null : draftOfVideo(capabilities, current),
  ]);
  if (build == null) return failure(404, "the video has no build yet");
  const user = sessionUser(request);
  const href = new URL(request.url).pathname;
  const videoFrame = async (page: string) => {
    if ("errors" in build) throw new Error("the video has no site");
    const granted = await mediaUrl(capabilities, build.site, page, user);
    return start != null && Number.isSafeInteger(start) && start >= 0
      ? `${granted}${granted.includes("?") ? "&" : "?"}t=${String(start)}`
      : granted;
  };
  if (path === "" && commit != null && commit !== "") {
    if ("errors" in build) return failure(404, "no video at this link");
    if (site == null) return failure(404, "no video at this link");
    if (site.site.root === "video") {
      const known = site.videos[0];
      if (known == null) return failure(404, "no video at this link");
      const [frame, bar] = await Promise.all([
        videoFrame(known.page),
        barOf(capabilities, request, { page: "repository", repository }),
      ]);
      return {
        bar: videoBar(bar, repository, { draft, title: known.title, href }),
        repository,
        video: known.id,
        title: known.title,
        frame,
      };
    }
    const [frame, names, bar] = await Promise.all([
      mediaUrl(capabilities, build.site, "", user),
      getRepositoryNamesMemoized(capabilities),
      barOf(capabilities, request, { page: "repository", repository }),
    ]);
    return { bar, repository, video: "", title: displayNameOf(names, repository), frame };
  }
  if ("errors" in build || !build.videos.includes(video)) {
    if (commit == null && path === "") return redirect(projectHref(repository));
    return failure(404, "no video at this link");
  }
  const known = site?.videos.find((one) => one.id === video);
  if (known == null) return failure(404, "no video at this link");
  const [frame, bar] = await Promise.all([
    videoFrame(known.page),
    barOf(capabilities, request, { page: "repository", repository }),
  ]);
  return {
    bar: videoBar(bar, repository, { draft, title: known.title, href }),
    repository,
    video,
    title: known.title,
    frame,
  };
}

/** The Drafts tab of a repository: every draft (not main), newest first, with its name, its id,
 * its state, its check, and when it was updated. */
async function branchesPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability | RunStorageCapability>,
  request: Request,
  repository: string,
): Promise<BranchesProps | Reply> {
  if (!validRepository(repository)) return failure(404, REPOSITORY_RULE);
  const [archived, refs, versions, repo, draftNames, bar] = await Promise.all([
    archivedPage(capabilities, repository),
    getRefsMemoized(capabilities, repository),
    getVersionsMemoized(capabilities, repository),
    getRepositoryMemoized(capabilities, repository),
    draftNamesOf(capabilities, repository),
    barOf(capabilities, request, { page: "repository", repository }),
  ]);
  if (archived != null) return archived;
  if (refs == null || repo == null) return failure(404, `there is no repository ${repository}`);
  const heads = refs.heads.filter(({ name }) => name !== "main");
  const [builds, commits] = await Promise.all([
    pipelinesOfCommits(
      capabilities,
      heads.map(({ commit }) => ({ repository, commit })),
    ),
    Promise.all(heads.map(({ commit }) => repo.readCommit(commit))),
  ]);
  const checks = await Promise.all(builds.map((rows) => checkOf(capabilities, rows)));
  const now = capabilities.clock.wall();
  const rows = heads.map((head, at): BranchRow => {
    const read = commits[at];
    const time = read == null ? "" : isoTime(read.authoredAt * 1000);
    return {
      name: displayNameOf(draftNames, head.name),
      branch: head.name,
      state: draftState(head, refs, versions),
      check: checks[at] ?? { state: "none" },
      time,
      updated: relativeTime(time, now),
    };
  });
  return {
    bar,
    repository,
    branches: rows.toSorted((a, b) => b.time.localeCompare(a.time) || a.branch.localeCompare(b.branch)),
  };
}

/** The name of a branch on a page: the name of the draft, or main. */
async function branchName(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  branch: string,
): Promise<string> {
  return branch === "main" ? branch : displayDraftName(capabilities, repository, branch);
}

/** The history of a branch, newest first, a page of 30 commits after `offset` commits: the
 * commit, its author and time, and the state of its build. */
async function commitsPage(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  request: Request,
  repository: string,
  branch: string,
  start: number | null | undefined,
): Promise<CommitsProps | Reply> {
  if (!validRepository(repository)) return failure(404, REPOSITORY_RULE);
  const [archived, refs, repo, names, name, bar] = await Promise.all([
    archivedPage(capabilities, repository),
    getRefsMemoized(capabilities, repository),
    getRepositoryMemoized(capabilities, repository),
    getRepositoryNamesMemoized(capabilities),
    branchName(capabilities, repository, branch),
    barOf(capabilities, request, { page: "repository", repository }),
  ]);
  if (archived != null) return archived;
  if (refs == null) return failure(404, `there is no repository ${repository}`);
  if (!refs.heads.some((head) => head.name === branch)) return failure(404, "no draft at this link");
  if (repo == null) return failure(404, `there is no repository ${repository}`);
  const offset = start != null && Number.isSafeInteger(start) && start >= 0 ? start : 0;
  const log = await repo.log({ ref: branch, limit: COMMITS_PER_PAGE + 1, offset });
  const hasMore = log.length > COMMITS_PER_PAGE;
  const shown = log.slice(0, COMMITS_PER_PAGE);
  const builds = await pipelinesOfCommits(
    capabilities,
    shown.map(({ hash }) => ({ repository, commit: hash })),
  );
  const checks = await Promise.all(builds.map((rows) => checkOf(capabilities, rows)));
  const commits = shown.map(({ hash, message, author, authoredAt }, at): CommitRow => ({
    hash,
    message,
    author: author.name,
    time: isoTime(authoredAt * 1000),
    check: checks[at] ?? { state: "none" },
  }));
  return { bar, repository, repositoryName: displayNameOf(names, repository), name, branch, commits, offset, hasMore };
}

/** The commit `sha` of a repository, or null when there is no repository or no commit. */
async function commitOf(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
  sha: string,
) {
  const repo = await getRepositoryMemoized(capabilities, repository);
  return repo == null ? null : repo.readCommit(sha);
}

/** The page of one commit: its message, author and time, the state of its build, and its videos
 * when the build passed. The code diff against its parent is loaded by the web app (Kumo's
 * Artifacts diff view) only with code mode on, as on the Code tab. */
async function commitPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability | RunStorageCapability>,
  request: Request,
  repository: string,
  sha: string,
): Promise<CommitProps | Reply> {
  if (!validRepository(repository)) return failure(404, REPOSITORY_RULE);
  if (!/^[0-9a-f]{40}$/.test(sha)) return (await archivedPage(capabilities, repository)) ?? failure(404, "not found");
  const [archived, repo, commit, rows, names, bar] = await Promise.all([
    archivedPage(capabilities, repository),
    getRepositoryMemoized(capabilities, repository),
    commitOf(capabilities, repository, sha),
    getPipelinesMemoized(capabilities, repository, sha),
    getRepositoryNamesMemoized(capabilities),
    barOf(capabilities, request, { page: "repository", repository }),
  ]);
  if (archived != null) return archived;
  if (repo == null) return failure(404, `there is no repository ${repository}`);
  if (commit == null) return failure(404, "no commit at this link");
  const newest = rows.reduce<PipelineRecord | null | undefined>(
    (latest, row) => (latest == null || row.n > latest.n ? row : latest),
    null,
  );
  const branch = newest?.branch;
  const now = capabilities.clock.wall();
  const current = currentOf(rows);
  const [check, videos, site, changes, pipelineRows, name] = await Promise.all([
    checkOf(capabilities, rows),
    videosOf(capabilities, repository, current, sha),
    siteOf(capabilities, current),
    changesFor(capabilities, repository, sha, () => null),
    Promise.all(rows.map((row) => pipelineRowOf(capabilities, row, names, now))),
    branch == null ? null : branchName(capabilities, repository, branch),
  ]);
  const detail: CommitDetail = {
    hash: commit.hash,
    message: commit.message,
    author: commit.author.name,
    time: isoTime(commit.authoredAt * 1000),
    check,
    videos: videos.map(({ video, title, link }): VideoLink => ({ video, title, link })),
    pipelines: pipelineRows,
  };
  return {
    bar,
    repository,
    name,
    branch,
    commit: detail,
    changes,
    behind: behindOfSite(site),
    retryable: newest == null || !pipelineIsActive(newest),
  };
}

/** The videos of a passed pipeline, from its snapshot and its site: each with its thumbnail, its length,
 * and the start and the link of each chapter. Null when the pipeline has no snapshot. */
async function buildVideosOf(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
  pipeline: PipelineRecord,
): Promise<TabVideos | null | undefined> {
  const [snapshot, site] = await Promise.all([
    getSnapshotMemoized(capabilities, pipeline.id),
    siteOf(capabilities, pipeline),
  ]);
  if (snapshot == null) return null;
  const { app } = settings(capabilities.bindings);
  const links = videoLinks(
    app,
    repository,
    snapshot.videos.map(({ id }) => id),
    pipeline.commit,
  );
  return {
    commit: pipeline.commit,
    n: pipeline.n,
    time: pipeline.ended_at ?? pipeline.created_at,
    videos: snapshot.videos.map((video, at): TabVideo => {
      const link = links[at] ?? "";
      const known = site?.videos.find((one) => one.id === video.id);
      if (known == null) throw new Error(`the site ${pipeline.site ?? ""} has no video ${video.id}`);
      // The start of each chapter: the sum of the lengths of the chapters before it, while each
      // length is known. The length of the video is the start after its last chapter.
      let start: number | null | undefined = 0;
      const chapters = video.chapters.map(({ id, heading, seconds }) => {
        const from = start;
        start = start == null || seconds == null ? null : start + seconds;
        return { id, heading, start: from, link: videoAt(link, from) };
      });
      return {
        id: video.id,
        title: video.title,
        link,
        still: stillUrl(repository, known.thumbnail),
        seconds: start,
        chapters,
      };
    }),
  };
}

/** The videos of the newest passed build of a draft: the build of the head comes first (`rows`: its
 * pipelines); when it did not pass, the newest passed build of the draft. Null when no build of the
 * draft passed. */
async function draftVideosOf(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
  branch: string,
  rows: readonly PipelineRecord[],
): Promise<TabVideos | null | undefined> {
  const pipeline = currentOf(rows) ?? (await newestPassedOfBranch(capabilities, "build", repository, branch));
  return pipeline == null ? null : buildVideosOf(capabilities, repository, pipeline);
}

/** The links of the published videos of a repository, by video: `rows` are the pipelines of main. */
async function publishedLinks(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
  rows: readonly PipelineRecord[],
): Promise<ReadonlyMap<string, string>> {
  const pipeline = currentOf(rows);
  const built = pipeline == null ? null : await getPipelineFileMemoized(capabilities, pipeline.id);
  if (built == null || "errors" in built) return new Map();
  const links = videoLinks(settings(capabilities.bindings).app, repository, built.videos, null);
  return new Map(built.videos.map((video, at) => [video, links[at] ?? ""]));
}

/** The page of a draft: its state, who pushed its head and when, the builds of its head, what it
 * changes from the newest version that it has, its videos and the links of the same videos on
 * main, the commits that Publish squashes, and its code diff against the same base (the hooks of the
 * Artifacts SDK). `refused` is why Publish or Close refused. */
async function branchPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability | RunStorageCapability>,
  request: Request,
  repository: string,
  branch: string,
  refused: string | null | undefined,
  view: PageView,
): Promise<BranchProps | Reply> {
  const [archived, refs, repo, names, name, bar] = await Promise.all([
    archivedPage(capabilities, repository),
    getRefsMemoized(capabilities, repository),
    getRepositoryMemoized(capabilities, repository),
    getRepositoryNamesMemoized(capabilities),
    displayDraftName(capabilities, repository, branch),
    barOf(capabilities, request, { page: "repository", repository }),
  ]);
  if (archived != null) return archived;
  if (refs == null) return failure(404, `there is no repository ${repository}`);
  const head = refs.heads.find((one) => one.name === branch);
  if (head == null) return failure(404, "no draft at this link");
  if (repo == null) return failure(404, `there is no repository ${repository}`);
  const { commit } = head;
  const main = mainIn(refs);
  const [rows, mainRows, read, history, versions] = await Promise.all([
    getPipelinesMemoized(capabilities, repository, commit),
    main == null ? [] : getPipelinesMemoized(capabilities, repository, main),
    repo.readCommit(commit),
    getHistoryMemoized(capabilities, repository, commit),
    getVersionsMemoized(capabilities, repository),
  ]);
  const newest = rows.reduce<PipelineRecord | null | undefined>(
    (latest, row) => (latest == null || row.n > latest.n ? row : latest),
    null,
  );
  const now = capabilities.clock.wall();
  const passed = currentOf(rows);
  const [check, videos, mains, site, current, changes, builds] = await Promise.all([
    checkOf(capabilities, rows),
    videosOf(capabilities, repository, passed, commit),
    publishedLinks(capabilities, repository, mainRows),
    siteOf(capabilities, passed),
    draftVideosOf(capabilities, repository, branch, rows),
    changesFor(capabilities, repository, commit, (video) => draftChangesHref(repository, branch, video)),
    Promise.all(rows.map((row) => pipelineRowOf(capabilities, row, names, now))),
  ]);
  return {
    bar,
    repository,
    name,
    branch,
    commit,
    author: read?.author.name ?? "",
    time: read == null ? "" : isoTime(read.authoredAt * 1000),
    state: draftState(head, refs, versions),
    version: versions.find((version) => version.draft === branch && version.source === commit)?.number,
    check,
    builds,
    retryable: newest == null || !pipelineIsActive(newest),
    commits: history == null ? [] : squashedOf(history, versions),
    videos: videos.map((video) => ({ ...video, main: mains.get(video.video) })),
    current,
    changes,
    changesFrom: changesFromOf(versions, changes?.base),
    refused,
    behind: behindOfSite(site),
    view,
  };
}

/** The pipelines of a list: every pipeline newest first, or the pipelines of `repository`, of main only for the
 * deployments, before the time `before`. An archived repository has none. */
async function pipelineRecords(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string | null | undefined,
  branch: "main" | null | undefined,
  before: string | null | undefined,
): Promise<PipelineRecord[]> {
  const [archived, rows] = await Promise.all([
    getArchivedRepositoriesMemoized(capabilities),
    pipelines(capabilities, {
      repository,
      ...(branch == null ? {} : { branch }),
      before: before == null || before === "" ? null : before,
    }),
  ]);
  return rows.filter((row) => !archived.includes(row.repository));
}

/** The page of the builds of every repository: every pipeline, newest first. */
async function buildsPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability | RunStorageCapability>,
  request: Request,
  before: string | null | undefined,
): Promise<BuildsProps> {
  const now = capabilities.clock.wall();
  const [names, rows, bar] = await Promise.all([
    getRepositoryNamesMemoized(capabilities),
    pipelineRecords(capabilities, null, null, before),
    barOf(capabilities, request, { page: "home" }),
  ]);
  const builds: PipelineRow[] = await Promise.all(rows.map((row) => pipelineRowOf(capabilities, row, names, now)));
  return { bar, repository: null, builds };
}

/** The page of the builds of one repository. */
async function repositoryBuildsPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability | RunStorageCapability>,
  request: Request,
  repository: string,
  before: string | null | undefined,
): Promise<RepositoryBuildsProps | Reply> {
  if (!validRepository(repository)) return failure(404, REPOSITORY_RULE);
  const now = capabilities.clock.wall();
  const [archived, refs, names, rows, bar] = await Promise.all([
    archivedPage(capabilities, repository),
    getRefsMemoized(capabilities, repository),
    getRepositoryNamesMemoized(capabilities),
    pipelineRecords(capabilities, repository, null, before),
    barOf(capabilities, request, { page: "repository", repository }),
  ]);
  if (archived != null) return archived;
  if (refs == null) return failure(404, `there is no repository ${repository}`);
  const builds: PipelineRow[] = await Promise.all(rows.map((row) => pipelineRowOf(capabilities, row, names, now)));
  return { bar, repository, repositoryName: displayNameOf(names, repository), builds };
}

/** The page of the deployments of every repository: the build pipelines of main (one for each
 * publish), newest first. */
async function deploymentsPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability | RunStorageCapability>,
  request: Request,
  before: string | null | undefined,
): Promise<DeploymentsProps> {
  const now = capabilities.clock.wall();
  const [names, rows, bar] = await Promise.all([
    getRepositoryNamesMemoized(capabilities),
    pipelineRecords(capabilities, null, "main", before),
    barOf(capabilities, request, { page: "home" }),
  ]);
  const deployments = await Promise.all(rows.map((row) => deploymentRowOf(capabilities, row, names, now)));
  return { bar, repository: null, deployments };
}

/** The page of the deployments of one repository. */
async function repositoryDeploymentsPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability | RunStorageCapability>,
  request: Request,
  repository: string,
  before: string | null | undefined,
): Promise<RepositoryDeploymentsProps | Reply> {
  if (!validRepository(repository)) return failure(404, REPOSITORY_RULE);
  const now = capabilities.clock.wall();
  const [archived, refs, names, rows, bar] = await Promise.all([
    archivedPage(capabilities, repository),
    getRefsMemoized(capabilities, repository),
    getRepositoryNamesMemoized(capabilities),
    pipelineRecords(capabilities, repository, "main", before),
    barOf(capabilities, request, { page: "repository", repository }),
  ]);
  if (archived != null) return archived;
  if (refs == null) return failure(404, `there is no repository ${repository}`);
  const deployments = await Promise.all(rows.map((row) => deploymentRowOf(capabilities, row, names, now)));
  return { bar, repository, repositoryName: displayNameOf(names, repository), deployments };
}

/** The page of one pipeline: the name of its draft, its state, its steps and times, the step that
 * failed and the errors (R2), its video links, and its version if it is one. */
async function pipelinePage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability | RunStorageCapability>,
  request: Request,
  input: { readonly project: string; readonly commit: string; readonly kind: PipelineKind; readonly n: number },
): Promise<PipelineProps | Reply> {
  const { project: repository, commit, kind, n } = input;
  if (!validRepository(repository) || !/^[0-9a-f]{40}$/.test(commit)) return failure(404, "not found");
  const id = `${repository}@${commit}/${kind}/${String(n)}`;
  const [archived, row, built, steps, newest, names, bar] = await Promise.all([
    archivedPage(capabilities, repository),
    pipelineOf(capabilities, id),
    getPipelineFileMemoized(capabilities, id),
    stepsOf(capabilities, id),
    newestPipeline(capabilities, { kind, repository, commit }),
    getRepositoryNamesMemoized(capabilities),
    barOf(capabilities, request, { page: "repository", repository }),
  ]);
  if (row == null || archived != null) return failure(404, "not found");
  const now = capabilities.clock.wall();
  const [videos, pipelineRow, name] = await Promise.all([
    videosOf(capabilities, repository, row, commit),
    pipelineRowOf(capabilities, row, names, now),
    branchName(capabilities, repository, row.branch),
  ]);
  const pipeline: PipelineDetail = {
    picks: built == null || "errors" in built ? null : built.narrators,
    stages: steps.map(({ step, ...fields }) => ({
      ...fields,
      name: step,
      seconds: stageSeconds(fields.started_at, fields.ended_at),
    })),
    ...pipelineRow,
    endedTime: row.ended_at == null ? null : relativeTime(row.ended_at, now),
    errors: built != null && "errors" in built ? built.errors : valueOrNull(row.error),
    videos: videos.map(({ video, title, link }): VideoLink => ({ video, title, link })),
    steps: built != null && built.steps != null ? built.steps : null,
  };
  return { bar, pipeline, name, retryable: newest == null || !pipelineIsActive(newest) };
}

/** The History tab of a repository: its versions, newest first, each with what it changed in one
 * line. */
async function historyPage(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  request: Request,
  repository: string,
): Promise<HistoryProps | Reply> {
  if (!validRepository(repository)) return failure(404, REPOSITORY_RULE);
  const [archived, refs, versions, names, bar] = await Promise.all([
    archivedPage(capabilities, repository),
    getRefsMemoized(capabilities, repository),
    getVersionsMemoized(capabilities, repository),
    getRepositoryNamesMemoized(capabilities),
    barOf(capabilities, request, { page: "repository", repository }),
  ]);
  if (archived != null) return archived;
  if (refs == null) return failure(404, `there is no repository ${repository}`);
  const rows: VersionRow[] = await Promise.all(
    versions.map(async (version) => {
      const changes = await changesFor(capabilities, repository, version.commit, () => null, version);
      return { ...version, summary: changes == null ? null : changesLine(changes) };
    }),
  );
  return { bar, repository, repositoryName: displayNameOf(names, repository), versions: rows };
}

/** The version `number` of a repository. The cache can be behind git (KV is eventually
 * consistent), for example right after the first publish: a miss reads main from git, fills the
 * cache, and looks again. */
async function versionOf(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
  number: number,
): Promise<Version | null | undefined> {
  const cached = (await getVersionsMemoized(capabilities, repository)).find((one) => one.number === number);
  return cached ?? (await versionsFromGit(capabilities, repository)).find((one) => one.number === number);
}

/** The videos of the build of a version, or null when it has no build that passed. */
async function versionVideosOf(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  repository: string,
  commit: string,
): Promise<TabVideos | null | undefined> {
  const pipeline = currentOf(await getPipelinesMemoized(capabilities, repository, commit));
  return pipeline == null ? null : buildVideosOf(capabilities, repository, pipeline);
}

/** The page of one version: who published it, from which draft, what it squashed, its videos, and
 * what it changed from the version before it. */
async function versionPage(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  request: Request,
  repository: string,
  number: number,
  view: PageView,
): Promise<VersionProps | Reply> {
  if (!validRepository(repository)) return failure(404, REPOSITORY_RULE);
  const [archived, version, bar] = await Promise.all([
    archivedPage(capabilities, repository),
    versionOf(capabilities, repository, number),
    barOf(capabilities, request, { page: "repository", repository }),
  ]);
  if (archived != null) return archived;
  if (version == null) return failure(404, `${repository} has no version ${String(number)}`);
  const [draftName, check, current, changes] = await Promise.all([
    displayDraftName(capabilities, repository, version.draft),
    checkOfCommit(capabilities, repository, version.commit),
    versionVideosOf(capabilities, repository, version.commit),
    changesFor(
      capabilities,
      repository,
      version.commit,
      (video) => versionChangesHref(repository, version.number, video),
      version,
    ),
  ]);
  return { bar, repository, version, draftName, check, current, changes, view };
}

/** The page of the diff of one video of a draft. */
async function draftVideoDiffPage(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  request: Request,
  repository: string,
  branch: string,
  videoId: string,
): Promise<VideoDiffProps | Reply> {
  if (!validRepository(repository)) return failure(404, REPOSITORY_RULE);
  if (branch === "main") return (await archivedPage(capabilities, repository)) ?? redirect(projectHref(repository));
  const [archived, refs, versions, name, bar] = await Promise.all([
    archivedPage(capabilities, repository),
    getRefsMemoized(capabilities, repository),
    getVersionsMemoized(capabilities, repository),
    displayDraftName(capabilities, repository, branch),
    barOf(capabilities, request, { page: "repository", repository }),
  ]);
  if (archived != null) return archived;
  if (refs == null) return failure(404, `there is no repository ${repository}`);
  const head = refs.heads.find((one) => one.name === branch);
  if (head == null) return failure(404, "no draft at this link");
  const [changes, check] = await Promise.all([
    changesFor(capabilities, repository, head.commit, (video) => draftChangesHref(repository, branch, video)),
    checkOfCommit(capabilities, repository, head.commit),
  ]);
  if (changes == null) return failure(404, "the changes show when the build passes");
  const video = changes.videos.find(({ id }) => id === videoId);
  if (video == null) return failure(404, `this draft has no video ${videoId}`);
  const href = draftChangesHref(repository, branch, videoId);
  return {
    bar: videoBar(bar, repository, { draft: { branch, name }, title: video.title, href }),
    repository,
    video,
    changes,
    check,
    from: { label: "In the draft", name, href: draftHref(repository, branch) },
    base: changesFromOf(versions, changes.base),
  };
}

/** The page of the diff of one video of a version. */
async function versionVideoDiffPage(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  request: Request,
  repository: string,
  number: number,
  videoId: string,
): Promise<VideoDiffProps | Reply> {
  if (!validRepository(repository)) return failure(404, REPOSITORY_RULE);
  const [archived, version, bar] = await Promise.all([
    archivedPage(capabilities, repository),
    versionOf(capabilities, repository, number),
    barOf(capabilities, request, { page: "repository", repository }),
  ]);
  if (archived != null) return archived;
  if (version == null) return failure(404, `${repository} has no version ${String(number)}`);
  const [changes, check] = await Promise.all([
    changesFor(
      capabilities,
      repository,
      version.commit,
      (video) => versionChangesHref(repository, version.number, video),
      version,
    ),
    checkOfCommit(capabilities, repository, version.commit),
  ]);
  if (changes == null) return failure(404, "the changes show when the build passes");
  const video = changes.videos.find(({ id }) => id === videoId);
  if (video == null) return failure(404, `this version has no video ${videoId}`);
  const href = versionChangesHref(repository, version.number, videoId);
  return {
    bar: videoBar(bar, repository, { draft: null, title: video.title, href }),
    repository,
    video,
    changes,
    check,
    from: { label: "In version", name: String(version.number), href: versionHref(repository, version.number) },
    base: version.number === 1 ? "nothing" : `version ${String(version.number - 1)}`,
  };
}

/** The page of the code browser: the Kumo Artifacts block at a ref and a path of the repository.
 * `tail` is the ref and the path; `search` is the tab of a folder. */
async function codePage(
  capabilities: Capabilities<BindingsCapability | RunStorageCapability>,
  request: Request,
  repository: string,
  kind: "tree" | "blob",
  tail: string,
  search: { readonly tab?: "files" | "commits" | null | undefined; readonly commit?: string | null | undefined },
): Promise<CodeProps | Reply> {
  if (!validRepository(repository)) return failure(404, REPOSITORY_RULE);
  const [archived, refs, bar] = await Promise.all([
    archivedPage(capabilities, repository),
    getRefsMemoized(capabilities, repository),
    barOf(capabilities, request, { page: "repository", repository }),
  ]);
  if (archived != null) return archived;
  if (refs == null) return failure(404, `there is no repository ${repository}`);
  const { ref, path } = splitCodePath(
    tail,
    refs.heads.map(({ name }) => name),
  );
  if (kind === "blob" && path === "") return failure(404, "no file at this link");
  const commits = kind === "tree" && search.tab === "commits";
  const commit = commits ? search.commit : null;
  const slash = path.lastIndexOf("/");
  const location: CodeLocation = commits
    ? { repo: repository, ref, tab: "commits", ...(commit == null || commit === "" ? {} : { commit }) }
    : kind === "blob"
      ? { repo: repository, ref, tab: "files", path: slash < 0 ? "" : path.slice(0, slash), file: path }
      : { repo: repository, ref, tab: "files", path, file: null };
  return { bar, repository, location };
}

/** The page of a draft. */
const DRAFT = "/projects/{repository}/drafts/{...branch}";

/** Why Publish refuses a draft with a newer head than the page showed. */
const DRAFT_MOVED = "the draft moved: review its new changes, then publish it";

/** The answer of a refused Publish or Close: the page of the draft, with why. */
async function refusedDraft(
  capabilities: Capabilities<WallClockCapability | BindingsCapability | RunStorageCapability>,
  request: Request,
  repository: string,
  branch: string,
  refused: string,
): Promise<Reply> {
  const props = await branchPage(capabilities, request, repository, branch, refused, "changes");
  if ("bar" in props) return pageAt(cloudApp, { to: DRAFT, params: { repository, branch } }, props);
  return props;
}

function loginRedirect(request: Request) {
  const url = new URL(request.url);
  return away(`/login?next=${encodeURIComponent(url.pathname + url.search)}`);
}

/** The reply that shows the page `back` of the app again, with its new props. */
function backTo(capabilities: Capabilities<BindingsCapability>, back: string): Reply {
  const { origin } = settings(capabilities.bindings).app;
  const page = new URL(back, origin);
  if (page.origin !== origin) return failure(400, "back is a path of the web app");
  return redirect(page.pathname + page.search);
}

/** The refusals of a new project: no name, or an id that the app cannot take. */
async function refusedProject(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  name: string,
): Promise<VideosProps["errors"] | null | undefined> {
  const noName = cleanName(name) === "" ? { name: "Type a name." } : null;
  if (!validRepository(repository)) {
    return { ...noName, id: "Type an address with 1 to 63 letters, digits and hyphens." };
  }
  if ((await archivedRepository(capabilities, repository)) != null) {
    return { ...noName, id: "An archived project has this address. Change it." };
  }
  using existing = await openRepository(capabilities, repository);
  if (existing != null) return { ...noName, id: "Another project has this address. Change it." };
  return noName;
}

/** The server of the web app: one handler for each page and each action of `cloudApp`. Its
 * `page` shows a page outside the table (the consent page of the OAuth server). */
export const server = createServer<Allowed>()(cloudApp, {
  version: cloudVersion(),
  document,
  origin: (capabilities) => settings(capabilities.bindings).app.origin,
  guard: async (capabilities, request) =>
    (await levelOf(capabilities, request)) == null ? loginRedirect(request) : null,
  error: async (capabilities, request, status, message) => ({
    component: "Error",
    props: { bar: await barOf(capabilities, request, { page: "error" }), status, message },
  }),
  pages: {
    "/": (capabilities, request) => videosPage(capabilities, request, {}),
    "/projects/{repository}": (capabilities, request, { params }) => mainPage(capabilities, request, params.repository),
    "/projects/{repository}/drafts": (capabilities, request, { params }) =>
      branchesPage(capabilities, request, params.repository),
    [DRAFT]: async (capabilities, request, { params, search }) => {
      const { repository, branch } = params;
      if (!validRepository(repository)) return failure(404, REPOSITORY_RULE);
      if (branch === "main") return (await archivedPage(capabilities, repository)) ?? redirect(projectHref(repository));
      return branchPage(capabilities, request, repository, branch, null, search.view ?? "changes");
    },
    "/projects/{repository}/changes/{video}/{...branch}": (capabilities, request, { params }) =>
      draftVideoDiffPage(capabilities, request, params.repository, params.branch, params.video),
    "/projects/{repository}/commits/{...branch}": (capabilities, request, { params, search }) =>
      commitsPage(capabilities, request, params.repository, params.branch, search.offset),
    "/projects/{repository}/commit/{commit}": (capabilities, request, { params }) =>
      commitPage(capabilities, request, params.repository, params.commit),
    "/projects/{repository}/history": (capabilities, request, { params }) =>
      historyPage(capabilities, request, params.repository),
    "/projects/{repository}/history/{version}": (capabilities, request, { params, search }) =>
      versionPage(capabilities, request, params.repository, params.version, search.view ?? "changes"),
    "/projects/{repository}/history/{version}/changes/{video}": (capabilities, request, { params }) =>
      versionVideoDiffPage(capabilities, request, params.repository, params.version, params.video),
    "/projects/{repository}/tree": (capabilities, request, { params, search }) =>
      codePage(capabilities, request, params.repository, "tree", "", search),
    "/projects/{repository}/tree/{...path}": (capabilities, request, { params, search }) =>
      codePage(capabilities, request, params.repository, "tree", params.path, search),
    "/projects/{repository}/blob/{...path}": (capabilities, request, { params }) =>
      codePage(capabilities, request, params.repository, "blob", params.path, {}),
    "/projects/{repository}/builds": (capabilities, request, { params, search }) =>
      repositoryBuildsPage(capabilities, request, params.repository, search.before),
    "/projects/{repository}/deployments": (capabilities, request, { params, search }) =>
      repositoryDeploymentsPage(capabilities, request, params.repository, search.before),
    "/builds": (capabilities, request, { search }) => buildsPage(capabilities, request, search.before),
    "/deployments": (capabilities, request, { search }) => deploymentsPage(capabilities, request, search.before),
    "/repositories/{project}/pipelines/{commit}/{kind}/{n}": (capabilities, request, { params }) =>
      pipelinePage(capabilities, request, params),
    "/r/{...link}": (capabilities, request, { params, search }) =>
      videoLinkPage(capabilities, request, params.link, search.t),
  },
  actions: {
    "/actions/project/create": async (capabilities, request, { repository, name }) => {
      const errors = await refusedProject(capabilities, repository, name);
      if (errors != null) return pageAt(cloudApp, { to: "/" }, await videosPage(capabilities, request, errors));
      using _repo = await makeRepository(capabilities, repository);
      await nameRepository(capabilities, repository, name);
      await forgetRepository(capabilities, repository);
      return redirect(projectHref(repository));
    },
    "/actions/project/rename": async (capabilities, _request, { repository, name, back }) => {
      const refused = await refusedRepository(capabilities, repository);
      if (refused != null) return refused;
      if (cleanName(name) === "") return failure(400, "A project needs a name");
      if ((await refsOf(capabilities, repository)) == null) {
        return failure(404, `there is no repository ${repository}`);
      }
      await nameRepository(capabilities, repository, name);
      return backTo(capabilities, back);
    },
    "/actions/project/archive": async (capabilities, request, { repository }) => {
      const refused = await refusedRepository(capabilities, repository);
      if (refused != null) return refused;
      await archiveRepository(capabilities, repository, sessionUser(request));
      return redirect("/");
    },
    "/actions/draft/rename": async (capabilities, _request, { repository, branch, name }) => {
      const refused = await refusedDraftAction(capabilities, repository, branch);
      if (refused != null) return refused;
      const next = cleanName(name);
      if (next === "") return failure(400, "a draft needs a name");
      const refs = await refsOf(capabilities, repository);
      if (refs == null || !refs.heads.some((head) => head.name === branch)) {
        return failure(404, "the project has no such draft");
      }
      await renameDraft(capabilities, repository, branch, next);
      return redirect(draftHref(repository, branch));
    },
    // Publish accepts the draft, and gives the version the name of the draft. Only Publish moves
    // main (the MCP tool publish too).
    "/actions/draft/publish": async (capabilities, request, { repository, branch, commit, base }) => {
      const refused = await refusedDraftAction(capabilities, repository, branch);
      if (refused != null) return refused;
      if (!/^[0-9a-f]{40}$/.test(commit)) return failure(400, "Publish needs the whole commit id");
      const publisher = capabilities.bindings.PUBLISHER.getByName(`publish:${repository}`);
      const result = await publisher.publish(repository, branch, commit, base, sessionUser(request));
      if ("refused" in result) {
        const why = result.moved === true ? DRAFT_MOVED : result.refused;
        return refusedDraft(capabilities, request, repository, branch, `publish refused: ${why}`);
      }
      return redirect(draftHref(repository, branch));
    },
    "/actions/draft/close": async (capabilities, request, { repository, branch, commit }) => {
      const refused = await refusedDraftAction(capabilities, repository, branch);
      if (refused != null) return refused;
      if (!/^[0-9a-f]{40}$/.test(commit)) return failure(400, "Close needs the whole commit id");
      const closed = await closeDraft(capabilities, repository, branch, commit);
      if (closed != null) return refusedDraft(capabilities, request, repository, branch, closed);
      return redirect(cloudApp.href({ to: "/projects/{repository}/drafts", params: { repository } }));
    },
    "/actions/pipeline/retry": async (capabilities, request, body) => {
      const existing = await pipelineOf(capabilities, `${body.project}@${body.commit}/${body.kind}/${String(body.n)}`);
      if (existing == null || (await archivedRepository(capabilities, existing.repository)) != null) {
        return failure(404, "not found");
      }
      const result = await retryPipeline(capabilities, existing.id, sessionUser(request), body.from);
      // The refusal has the ids that the agent needs. The page offers Retry only when it is possible, so
      // its data is old.
      if ("refused" in result) return failure(409, "this build cannot run again now: load its page again");
      const { repository: project, commit, kind, n } = result.pipeline;
      if (body.redirect === "commit") {
        return redirect(
          cloudApp.href({ to: "/projects/{repository}/commit/{commit}", params: { repository: project, commit } }),
        );
      }
      return redirect(
        cloudApp.href({
          to: "/repositories/{project}/pipelines/{commit}/{kind}/{n}",
          params: { project, commit, kind, n },
        }),
      );
    },
    // Saves the code mode of the signed-in person, then sends the browser back to the page `back`
    // of the app: Inertia loads its new props.
    "/actions/code-mode": async (capabilities, request, { codeMode, back }) => {
      const user = sessionUser(request);
      if (user === "") return failure(401, "sign in to change your preferences");
      await setCodeMode(capabilities, user, codeMode);
      return backTo(capabilities, back);
    },
    "/actions/sign-out": async (capabilities) => {
      const { url, cookie } = await logout(capabilities);
      return away(url, { "Set-Cookie": cookie });
    },
  },
});

/** The thumbnail PNG of a video of a repository, for a signed-in person. Its name has a hash of its
 * bytes, so the browser keeps it. */
async function stillPage(
  capabilities: Capabilities<Allowed>,
  request: Request,
  repositoryPart: string,
  namePart: string,
): Promise<Response> {
  const repository = decodePath(repositoryPart);
  const name = decodePath(namePart);
  if (repository == null || name == null) {
    return server.error(capabilities, request, 404, "not found");
  }
  const object = await readThumbnail(capabilities, repository, name);
  if (object == null) return server.error(capabilities, request, 404, "not found");
  return new Response(object.body, {
    headers: { "Content-Type": "image/png", "Cache-Control": await cacheControl(name, true) },
  });
}

/** Whether `pathname` is in the web app: a page, an action or a thumbnail, also one that the
 * table does not have. */
const inApp = (pathname: string): boolean =>
  pathname === "/" ||
  pathname === "/projects" ||
  ["/projects/", "/builds", "/deployments", "/repositories/", "/r/", "/actions/", "/stills/"].some((prefix) =>
    pathname.startsWith(prefix),
  );

/** The routes of the web app, or null when the path is none of them: the sign-in, the git views,
 * the thumbnails, then the pages and the actions of `cloudApp`. */
export async function web(capabilities: Capabilities<Allowed>, request: Request): Promise<Response | null | undefined> {
  const url = new URL(request.url);
  const { pathname } = url;
  if (pathname === "/login") return login(capabilities, url);
  if (pathname === "/signed-out") return signedOut(capabilities);
  if (pathname.startsWith(`${ARTIFACTS_API}/`)) {
    const named = /^\/api\/artifacts\/namespaces\/[^/]+\/repos\/([^/]+)/.exec(pathname)?.[1];
    const name = named == null ? null : decodePath(named);
    if (name != null && (await archivedRepository(capabilities, name)) != null) return text(404, "not found");
    const path = libraryArtifactsPath(pathname);
    if (path == null) return text(404, "not found");
    url.pathname = path;
    return artifactsHandler(capabilities)(new Request(url, request));
  }
  // A link of an archived repository is gone for everyone, also with no session. The page of the
  // link decodes its whole path (`/r/finance%2Fvideo/`), so this check does too.
  const link = pathname.startsWith("/r/") ? decodePath(pathname) : null;
  const linked = link == null ? null : /^\/r\/([^/]+)\//.exec(link)?.[1];
  if (linked != null && (await getArchivedRepositoriesMemoized(capabilities)).includes(linked)) {
    return server.error(capabilities, request, 404, `the repository ${linked} is archived`);
  }
  const answer = await server.fetch(capabilities, request);
  if (answer != null || !inApp(pathname)) return answer;
  if ((await levelOf(capabilities, request)) == null) {
    return server.reply(capabilities, request, loginRedirect(request));
  }
  const still = /^\/stills\/([^/]+)\/([^/]+)$/.exec(pathname);
  if (still?.[1] != null && still[2] != null) {
    if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
    return stillPage(capabilities, request, still[1], still[2]);
  }
  return server.error(capabilities, request, 404, "not found");
}
