import type { BuildView } from "./pipeline-types.ts";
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
// The pages of the domains: Projects (the front page and each project, with its Drafts and its
// History), Builds (code mode) and Video (the page of a video link: the app's top bar, then
// the video in a frame of the media origin). The History of a project is main in git (ADR 31):
// its versions, and what each changed. A build link goes to its project, its draft and, if it is
// a version, the version. Every page has the top bar (bar.ts).

import type { Capabilities } from "@beff/diy";
import { type AuthorizeRule, createArtifactsHandler } from "@cloudflare/artifacts/server";
import {
  changesLine,
  cloudApp,
  COMMITS_PER_PAGE,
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
import { away, createServer, failure, pageAt, redirect, type Reply } from "aula-inertia/server";

import { barOf, shownRepositories, type DraftOfVideo } from "./bar.ts";
import { behindOfBuild } from "./behind.ts";
import { readPipeline, readSnapshot, readThumbnail, retryPipeline } from "./build.ts";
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
import { displayDraftName, draftNamesOf, renameDraft } from "./drafts.ts";
import { decodePath, settings, text } from "./env.ts";
import { cloudVersion, document } from "./inertia.ts";
import { mediaUrl } from "./media-auth.ts";
import { cleanName, displayNameOf } from "./names.ts";
import {
  archiveRepository,
  archivedRepositories,
  archivedRepository,
  currentPipeline,
  newestPassedOfBranch,
  pipelineIsActive,
  pipelineOf,
  stepsOf,
  pipelines,
  pipelinesOf,
  newestPipeline,
  type PipelineRecord,
} from "./records.ts";
import {
  historyOf,
  makeRepository,
  password,
  pushRefs,
  REPOSITORY_RULE,
  repository as openRepository,
  validRepository,
} from "./repos.ts";
import { setCodeMode } from "./preferences.ts";
import { displayRepositoryName, nameRepository, repositoryNames } from "./repository-names.ts";
import { levelOf, login, logout, sessionUser, signedOut } from "./session.ts";
import { readSite } from "./site.ts";
import { squashedOf } from "./squash.ts";

/** The capabilities of the web app. */
type Allowed = FetchCapability | WallClockCapability | BindingsCapability;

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

/** The step that the pages show for a pipeline that is not ended. */
const stepOfRow = (row: PipelineRecord): string | null | undefined =>
  row.state === "accepted" ? "Not started" : row.state === "queued" ? "In the queue" : row.step;

/** The state of a pipeline as the check of a commit, a draft or a version: `none` for a commit with no
 * pipeline. */
const checkOfRow = (row: PipelineRecord | null | undefined, built?: BuildView | null | undefined): Check => {
  if (row == null) return { state: "none" };
  if (row.state === "passed") return { state: "passed" };
  if (row.state === "failed" || row.state === "refused" || row.state === "stopped") {
    const errors = built != null && "errors" in built ? built.errors : (row.error ?? "");
    return { state: row.state, errors };
  }
  const step = stepOfRow(row);
  return { state: "building", ...(step == null || step === "" ? {} : { step }) };
};

/** The newest pipeline that passed of a commit, or else its newest pipeline: the check that the pages show,
 * and the result of the pipeline when it has one. */
async function stateOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  commit: string,
): Promise<{
  readonly check: Check;
  readonly built: BuildView | null | undefined;
  readonly pipeline: PipelineRecord | null | undefined;
}> {
  const current = await currentPipeline(capabilities, "build", repository, commit);
  if (current != null) {
    return { check: { state: "passed" }, built: await readPipeline(capabilities, current.id), pipeline: current };
  }
  const newest = (await pipelinesOf(capabilities, repository, commit)).find((row) => row.kind === "build");
  if (newest == null) return { check: checkOfRow(null), built: null, pipeline: null };
  if (pipelineIsActive(newest)) {
    return { check: checkOfRow(newest), built: null, pipeline: newest };
  }
  const built = await readPipeline(capabilities, newest.id);
  return { check: checkOfRow(newest, built), built, pipeline: newest };
}

const foldersOf = (built: BuildView | null | undefined): readonly string[] =>
  built == null || "errors" in built ? [] : built.videos;

/** The videos of the build of a commit of a repository, with the title, the description and the
 * chapters that the metadata file of its build gave (the site record), and their links: of the commit, or of main (published) when `commit`
 * is null. */
async function videosOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  built: BuildView | null | undefined,
  commit: string | null | undefined,
  pipelineId: string | null | undefined,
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
        still: pipelineId == null || pipelineId === "" ? "" : stillUrl(pipelineId, video),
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
  const mainPipeline = main == null ? null : await currentPipeline(capabilities, "build", repository, main);
  const built = mainPipeline == null ? null : await readPipeline(capabilities, mainPipeline.id);
  if (built == null || "errors" in built) return { kind: "series", series: [] };
  const videos = await videosOf(capabilities, repository, built, null, mainPipeline?.id);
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
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  branch: string,
  commit: string,
): Promise<number | null | undefined> {
  if (branch !== "main") return null;
  return (await versionsOfRepository(capabilities, repository)).find((version) => version.commit === commit)?.number;
}

/** A pipeline row of a list or a detail page: its row, the name of its project (`names`: the names
 * of the repositories by id), its time and its version. */
async function pipelineRowOf(
  capabilities: Capabilities<BindingsCapability>,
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
  capabilities: Capabilities<BindingsCapability>,
  row: PipelineRecord,
  names: ReadonlyMap<string, string>,
  now: number,
): Promise<DeploymentRow> {
  const pipeline = await pipelineRowOf(capabilities, row, names, now);
  const version = (await versionsOfRepository(capabilities, row.repository)).find((one) => one.commit === row.commit);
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

/** The head of each branch of a repository (main too), from the cache of git, or null when there
 * is no repository. */
async function refsOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
): Promise<{ name: string; commit: string }[] | null | undefined> {
  return (await cachedRefs(capabilities, repository))?.heads.map(({ name, commit }) => ({ name, commit }));
}

/** The refusal of a repository of a page path: not a valid name, or archived. */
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

/** The page of the published videos of each repository: the videos of the build of its main. */
async function videosPage(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  errors: VideosProps["errors"],
): Promise<VideosProps> {
  const names = await repositoryNames(capabilities);
  const repositories: RepositoryRow[] = await Promise.all(
    (await shownRepositories(capabilities)).map(async (repository) => {
      const { kind, series } = await publishedOf(
        capabilities,
        repository,
        (await refsOf(capabilities, repository)) ?? [],
      );
      return { repository, name: displayNameOf(names, repository), kind, series };
    }),
  );
  return { bar: await barOf(capabilities, request, { page: "home" }), repositories, errors };
}

/** The page of a repository: the published videos of its main, by series. */
async function mainPage(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  repository: string,
): Promise<RepositoryProps | Reply> {
  const refused = await refusedRepository(capabilities, repository);
  if (refused != null) return refused;
  const refs = await refsOf(capabilities, repository);
  if (refs == null) return failure(404, `there is no repository ${repository}`);
  const { kind, series } = await publishedOf(capabilities, repository, refs);
  const bar = await barOf(capabilities, request, { page: "repository", repository });
  return { bar, repository, repositoryName: await displayRepositoryName(capabilities, repository), kind, series };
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
 * single-use grant for the signed-in user. `start` is the second where the video starts. */
async function videoLinkPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  request: Request,
  link: string,
  start: number | null | undefined,
): Promise<VideoProps | Reply> {
  const parts = /^([^/]+)\/(?:@([0-9a-f]{40})\/)?(.*)$/.exec(link);
  const repository = parts?.[1];
  if (repository == null) return failure(404, "no video at this link");
  const commit = parts?.[2];
  const path = parts?.[3] ?? "";
  if ((await archivedRepository(capabilities, repository)) != null) {
    return failure(404, `the repository ${repository} is archived`);
  }
  const video = path.replace(/\/$/, "");
  if (path !== "" && !path.endsWith("/")) return failure(404, "no video at this link");
  if (!validRepository(repository)) return failure(404, REPOSITORY_RULE);
  const at = commit ?? (await mainOf(capabilities, repository));
  if (at == null) return failure(404, `${repository} has no published video`);
  const current = await currentPipeline(capabilities, "build", repository, at);
  const build = current == null ? null : await readPipeline(capabilities, current.id);
  if (current == null || build == null) return failure(404, `${at} has no build yet`);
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
    const site = await readSite(capabilities, build.site);
    if (site == null) return failure(404, "no video at this link");
    if (site.site.root === "video") {
      const known = site.videos[0];
      if (known == null) return failure(404, "no video at this link");
      const frame = await videoFrame(known.page);
      const draft = await draftOfVideo(capabilities, current);
      const bar = await barOf(capabilities, request, { page: "video", repository, draft, title: known.title, href });
      return { bar, repository, video: known.id, title: known.title, frame };
    }
    const frame = await mediaUrl(capabilities, build.site, "", user);
    const bar = await barOf(capabilities, request, { page: "repository", repository });
    const title = await displayRepositoryName(capabilities, repository);
    return { bar, repository, video: "", title, frame };
  }
  if ("errors" in build || !build.videos.includes(video)) {
    if (commit == null && path === "") return redirect(projectHref(repository));
    return failure(404, "no video at this link");
  }
  const site = await readSite(capabilities, build.site);
  const known = site?.videos.find((one) => one.id === video);
  if (known == null) return failure(404, "no video at this link");
  const frame = await videoFrame(known.page);
  const draft = commit == null ? null : await draftOfVideo(capabilities, current);
  const bar = await barOf(capabilities, request, { page: "video", repository, draft, title: known.title, href });
  return { bar, repository, video, title: known.title, frame };
}

/** The Drafts tab of a repository: every draft (not main), newest first, with its name, its id,
 * its state, its check, and when it was updated. */
async function branchesPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  request: Request,
  repository: string,
): Promise<BranchesProps | Reply> {
  const refused = await refusedRepository(capabilities, repository);
  if (refused != null) return refused;
  const refs = await cachedRefs(capabilities, repository);
  if (refs == null) return failure(404, `there is no repository ${repository}`);
  const versions = await versionsAt(capabilities, repository, refs.heads.find(({ name }) => name === "main")?.commit);
  const drafts = refs.heads
    .filter(({ name }) => name !== "main")
    .map((head) => ({ head, state: draftState(head, refs, versions) }));
  using repo = await openRepository(capabilities, repository);
  if (repo == null) return failure(404, `there is no repository ${repository}`);
  const now = capabilities.clock.wall();
  const names = await draftNamesOf(capabilities, repository);
  const rows: BranchRow[] = [];
  for (const { head, state } of drafts) {
    const read = await repo.readCommit(head.commit);
    const time = read == null ? "" : isoTime(read.authoredAt * 1000);
    const stateOfHead = await stateOf(capabilities, repository, head.commit);
    rows.push({
      name: displayNameOf(names, head.name),
      branch: head.name,
      state,
      check: stateOfHead.check,
      time,
      updated: relativeTime(time, now),
    });
  }
  return {
    bar: await barOf(capabilities, request, { page: "repository", repository }),
    repository,
    repositoryName: await displayRepositoryName(capabilities, repository),
    branches: rows.toSorted((a, b) => b.time.localeCompare(a.time) || a.branch.localeCompare(b.branch)),
  };
}

/** The history of a branch, newest first, a page of 30 commits after `offset` commits: the
 * commit, its author and time, and the state of its build (its build JSON in R2, or its running
 * step). The icon of each video and the links are those of the build of the commit. */
async function commitsPage(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  repository: string,
  branch: string,
  start: number | null | undefined,
): Promise<CommitsProps | Reply> {
  const refused = await refusedRepository(capabilities, repository);
  if (refused != null) return refused;
  const refs = await refsOf(capabilities, repository);
  if (refs == null) return failure(404, `there is no repository ${repository}`);
  if (!refs.some(({ name }) => name === branch)) return failure(404, `${repository} has no branch ${branch}`);
  const offset = start != null && Number.isSafeInteger(start) && start >= 0 ? start : 0;
  using repo = await openRepository(capabilities, repository);
  if (repo == null) return failure(404, `there is no repository ${repository}`);
  const log = await repo.log({ ref: branch, limit: COMMITS_PER_PAGE + 1, offset });
  const hasMore = log.length > COMMITS_PER_PAGE;
  const commits: CommitRow[] = await Promise.all(
    log.slice(0, COMMITS_PER_PAGE).map(async ({ hash, message, author, authoredAt }) => ({
      hash,
      message,
      author: author.name,
      time: isoTime(authoredAt * 1000),
      check: (await stateOf(capabilities, repository, hash)).check,
    })),
  );
  const name = branch === "main" ? branch : await displayDraftName(capabilities, repository, branch);
  const bar = await barOf(capabilities, request, { page: "repository", repository });
  const repositoryName = await displayRepositoryName(capabilities, repository);
  return { bar, repository, repositoryName, name, branch, commits, offset, hasMore };
}

/** The page of one commit: its message, author and time, the state of its build, and its videos
 * when the build passed. The code diff against its parent is loaded by the web app (Kumo's
 * Artifacts diff view) only with code mode on, as on the Code tab. */
async function commitPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  request: Request,
  repository: string,
  sha: string,
): Promise<CommitProps | Reply> {
  const refused = await refusedRepository(capabilities, repository);
  if (refused != null) return refused;
  if (!/^[0-9a-f]{40}$/.test(sha)) return failure(404, "not found");
  using repo = await openRepository(capabilities, repository);
  if (repo == null) return failure(404, `there is no repository ${repository}`);
  const commit = await repo.readCommit(sha);
  if (commit == null) return failure(404, `there is no commit ${sha} in ${repository}`);
  const state = await stateOf(capabilities, repository, sha);
  const current = await currentPipeline(capabilities, "build", repository, sha);
  const currentBuilt = current == null ? null : await readPipeline(capabilities, current.id);
  const videos: Video[] =
    currentBuilt != null && !("errors" in currentBuilt)
      ? await videosOf(capabilities, repository, currentBuilt, sha, current?.id)
      : [];
  const rows = await pipelinesOf(capabilities, repository, sha);
  const newest = rows.reduce<PipelineRecord | null | undefined>(
    (latest, row) => (latest == null || row.n > latest.n ? row : latest),
    null,
  );
  const names = await repositoryNames(capabilities);
  const detail: CommitDetail = {
    hash: commit.hash,
    message: commit.message,
    author: commit.author.name,
    time: isoTime(commit.authoredAt * 1000),
    check: state.check,
    videos: videos.map(({ video, title, link }): VideoLink => ({ video, title, link })),
    pipelines: await Promise.all(rows.map((row) => pipelineRowOf(capabilities, row, names, capabilities.clock.wall()))),
  };
  const branch = newest?.branch;
  const name =
    branch == null ? null : branch === "main" ? branch : await displayDraftName(capabilities, repository, branch);
  return {
    bar: await barOf(capabilities, request, { page: "repository", repository }),
    repository,
    name,
    branch,
    commit: detail,
    changes: await changesFor(capabilities, repository, sha, () => null),
    behind: await behindOfBuild(capabilities, currentBuilt),
    retryable: newest == null || !pipelineIsActive(newest),
  };
}

/** The videos of a passed pipeline, from its snapshot: each with its thumbnail, its length, and
 * the start and the link of each chapter. Null when the pipeline has no snapshot. */
async function buildVideosOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  pipeline: PipelineRecord,
): Promise<TabVideos | null | undefined> {
  const snapshot = await readSnapshot(capabilities, pipeline.id);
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
        still: stillUrl(pipeline.id, video.id),
        seconds: start,
        chapters,
      };
    }),
  };
}

/** The videos of the newest passed build of a draft: the build of the head comes first; when it
 * did not pass, the newest passed build of the draft. Null when no build of the draft passed. */
async function draftVideosOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  branch: string,
  head: string,
): Promise<TabVideos | null | undefined> {
  const pipeline =
    (await currentPipeline(capabilities, "build", repository, head)) ??
    (await newestPassedOfBranch(capabilities, "build", repository, branch));
  return pipeline == null ? null : buildVideosOf(capabilities, repository, pipeline);
}

/** The page of a draft: its state, who pushed its head and when, the builds of its head, what it
 * changes from the newest version that it has, its videos and the links of the same videos on
 * main, the commits that Publish squashes, and its code diff against the same base (the hooks of the
 * Artifacts SDK). `refused` is why Publish or Close refused. */
async function branchPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  request: Request,
  repository: string,
  branch: string,
  refused: string | null | undefined,
  view: PageView,
): Promise<BranchProps | Reply> {
  const config = settings(capabilities.bindings);
  const refs = await cachedRefs(capabilities, repository);
  if (refs == null) return failure(404, `there is no repository ${repository}`);
  const head = refs.heads.find(({ name }) => name === branch);
  if (head == null) return failure(404, `${repository} has no draft ${branch}`);
  const { commit } = head;
  const main = refs.heads.find(({ name }) => name === "main")?.commit;
  const versions = await versionsAt(capabilities, repository, main);
  const state = await stateOf(capabilities, repository, commit);
  const built = state.built;
  const mainBuilt = main == null ? null : (await stateOf(capabilities, repository, main)).built;
  const published = foldersOf(mainBuilt);
  const mains = videoLinks(config.app, repository, published, null);
  const videos = (await videosOf(capabilities, repository, built, commit, state.pipeline?.id)).map((video) => {
    const at = published.indexOf(video.video);
    return { ...video, main: at < 0 ? undefined : mains[at] };
  });
  using repo = await openRepository(capabilities, repository);
  if (repo == null) return failure(404, `there is no repository ${repository}`);
  const read = await repo.readCommit(commit);
  const history = await historyOf(repo, commit);
  const rows = await pipelinesOf(capabilities, repository, commit);
  const newest = rows.reduce<PipelineRecord | null | undefined>(
    (latest, row) => (latest == null || row.n > latest.n ? row : latest),
    null,
  );
  const now = capabilities.clock.wall();
  const names = await repositoryNames(capabilities);
  const name = await displayDraftName(capabilities, repository, branch);
  const changes = await changesFor(capabilities, repository, commit, (video) =>
    draftChangesHref(repository, branch, video),
  );
  return {
    bar: await barOf(capabilities, request, { page: "repository", repository }),
    repository,
    name,
    branch,
    commit,
    author: read?.author.name ?? "",
    time: read == null ? "" : isoTime(read.authoredAt * 1000),
    state: draftState(head, refs, versions),
    version: versions.find((version) => version.draft === branch && version.source === commit)?.number,
    check: state.check,
    builds: await Promise.all(rows.map((row) => pipelineRowOf(capabilities, row, names, now))),
    retryable: newest == null || !pipelineIsActive(newest),
    commits: squashedOf(history, versions),
    videos,
    current: await draftVideosOf(capabilities, repository, branch, commit),
    changes,
    changesFrom: changesFromOf(versions, changes?.base),
    refused,
    behind: await behindOfBuild(capabilities, built),
    view,
  };
}

/** The pipelines of a list: every pipeline newest first, or the pipelines of `repository`, of main only for the
 * deployments, before the time `before`. An archived repository has none. */
async function pipelineRecords(
  capabilities: Capabilities<BindingsCapability>,
  repository: string | null | undefined,
  branch: "main" | null | undefined,
  before: string | null | undefined,
): Promise<PipelineRecord[]> {
  const archived = repository == null ? new Set(await archivedRepositories(capabilities)) : new Set<string>();
  const rows = await pipelines(capabilities, {
    repository,
    ...(branch == null ? {} : { branch }),
    before: before == null || before === "" ? null : before,
  });
  return rows.filter((row) => !archived.has(row.repository));
}

/** The page of the builds of every repository: every pipeline, newest first. */
async function buildsPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  request: Request,
  before: string | null | undefined,
): Promise<BuildsProps> {
  const now = capabilities.clock.wall();
  const names = await repositoryNames(capabilities);
  const rows = await pipelineRecords(capabilities, null, null, before);
  const builds: PipelineRow[] = await Promise.all(rows.map((row) => pipelineRowOf(capabilities, row, names, now)));
  return { bar: await barOf(capabilities, request, { page: "home" }), repository: null, builds };
}

/** The page of the builds of one repository. */
async function repositoryBuildsPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  request: Request,
  repository: string,
  before: string | null | undefined,
): Promise<RepositoryBuildsProps | Reply> {
  const refused = await refusedRepository(capabilities, repository);
  if (refused != null) return refused;
  if ((await refsOf(capabilities, repository)) == null) return failure(404, `there is no repository ${repository}`);
  const now = capabilities.clock.wall();
  const names = await repositoryNames(capabilities);
  const rows = await pipelineRecords(capabilities, repository, null, before);
  const builds: PipelineRow[] = await Promise.all(rows.map((row) => pipelineRowOf(capabilities, row, names, now)));
  return {
    bar: await barOf(capabilities, request, { page: "repository", repository }),
    repository,
    repositoryName: displayNameOf(names, repository),
    builds,
  };
}

/** The page of the deployments of every repository: the build pipelines of main (one for each
 * publish), newest first. */
async function deploymentsPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  request: Request,
  before: string | null | undefined,
): Promise<DeploymentsProps> {
  const now = capabilities.clock.wall();
  const names = await repositoryNames(capabilities);
  const rows = await pipelineRecords(capabilities, null, "main", before);
  const deployments = await Promise.all(rows.map((row) => deploymentRowOf(capabilities, row, names, now)));
  return { bar: await barOf(capabilities, request, { page: "home" }), repository: null, deployments };
}

/** The page of the deployments of one repository. */
async function repositoryDeploymentsPage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  request: Request,
  repository: string,
  before: string | null | undefined,
): Promise<RepositoryDeploymentsProps | Reply> {
  const refused = await refusedRepository(capabilities, repository);
  if (refused != null) return refused;
  if ((await refsOf(capabilities, repository)) == null) return failure(404, `there is no repository ${repository}`);
  const now = capabilities.clock.wall();
  const names = await repositoryNames(capabilities);
  const rows = await pipelineRecords(capabilities, repository, "main", before);
  const deployments = await Promise.all(rows.map((row) => deploymentRowOf(capabilities, row, names, now)));
  return {
    bar: await barOf(capabilities, request, { page: "repository", repository }),
    repository,
    repositoryName: displayNameOf(names, repository),
    deployments,
  };
}

/** The page of one pipeline: its state, its steps and times, the step that failed and the errors (R2),
 * its video links, and its version if it is one. */
async function pipelinePage(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  request: Request,
  input: { readonly project: string; readonly commit: string; readonly kind: PipelineKind; readonly n: number },
): Promise<PipelineProps | Reply> {
  if (!validRepository(input.project)) return failure(404, "not found");
  const row = await pipelineOf(capabilities, `${input.project}@${input.commit}/${input.kind}/${String(input.n)}`);
  if (row == null) return failure(404, "not found");
  if ((await archivedRepository(capabilities, row.repository)) != null) return failure(404, "not found");
  const built = await readPipeline(capabilities, row.id);
  const errors = built != null && "errors" in built ? built.errors : valueOrNull(row.error);
  const videos = await videosOf(capabilities, row.repository, built, row.commit, row.id);
  const now = capabilities.clock.wall();
  const names = await repositoryNames(capabilities);
  const pipeline: PipelineDetail = {
    picks: built == null || "errors" in built ? null : built.narrators,
    stages: (await stepsOf(capabilities, row.id)).map(({ step, ...fields }) => ({
      ...fields,
      name: step,
      seconds: stageSeconds(fields.started_at, fields.ended_at),
    })),
    ...(await pipelineRowOf(capabilities, row, names, now)),
    endedTime: row.ended_at == null ? null : relativeTime(row.ended_at, now),
    errors,
    videos: videos.map(({ video, title, link }): VideoLink => ({ video, title, link })),
    steps: built != null && built.steps != null ? built.steps : null,
  };
  const newest = await newestPipeline(capabilities, row);
  const bar = await barOf(capabilities, request, { page: "repository", repository: row.repository });
  return { bar, pipeline, retryable: newest == null || !pipelineIsActive(newest) };
}

/** The History tab of a repository: its versions, newest first, each with what it changed in one
 * line. */
async function historyPage(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  repository: string,
): Promise<HistoryProps | Reply> {
  const refused = await refusedRepository(capabilities, repository);
  if (refused != null) return refused;
  const refs = await refsOf(capabilities, repository);
  if (refs == null) return failure(404, `there is no repository ${repository}`);
  const versions = await versionsAt(capabilities, repository, refs.find(({ name }) => name === "main")?.commit);
  const rows: VersionRow[] = await Promise.all(
    versions.map(async (version) => {
      const changes = await changesFor(capabilities, repository, version.commit, () => null, version);
      return { ...version, summary: changes == null ? null : changesLine(changes) };
    }),
  );
  return {
    bar: await barOf(capabilities, request, { page: "repository", repository }),
    repository,
    repositoryName: await displayRepositoryName(capabilities, repository),
    versions: rows,
  };
}

/** The version `number` of a repository. The cache can be behind git (KV is eventually
 * consistent), for example right after the first publish: a miss reads main from git, fills the
 * cache, and looks again. */
async function versionOf(
  capabilities: Capabilities<BindingsCapability>,
  repository: string,
  number: number,
): Promise<Version | null | undefined> {
  const cached = (await versionsOfRepository(capabilities, repository)).find((one) => one.number === number);
  return cached ?? (await versionsFromGit(capabilities, repository)).find((one) => one.number === number);
}

/** The page of one version: who published it, from which draft, what it squashed, its videos, and
 * what it changed from the version before it. */
async function versionPage(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  repository: string,
  number: number,
  view: PageView,
): Promise<VersionProps | Reply> {
  const refused = await refusedRepository(capabilities, repository);
  if (refused != null) return refused;
  const version = await versionOf(capabilities, repository, number);
  if (version == null) return failure(404, `${repository} has no version ${String(number)}`);
  const state = await stateOf(capabilities, repository, version.commit);
  return {
    bar: await barOf(capabilities, request, { page: "repository", repository }),
    repository,
    version,
    draftName: await displayDraftName(capabilities, repository, version.draft),
    check: state.check,
    current:
      state.check.state === "passed" && state.pipeline != null
        ? await buildVideosOf(capabilities, repository, state.pipeline)
        : null,
    changes: await changesFor(
      capabilities,
      repository,
      version.commit,
      (video) => versionChangesHref(repository, version.number, video),
      version,
    ),
    view,
  };
}

/** The page of the diff of one video of a draft. */
async function draftVideoDiffPage(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  repository: string,
  branch: string,
  videoId: string,
): Promise<VideoDiffProps | Reply> {
  const refused = await refusedRepository(capabilities, repository);
  if (refused != null) return refused;
  if (branch === "main") return redirect(projectHref(repository));
  const refs = await cachedRefs(capabilities, repository);
  if (refs == null) return failure(404, `there is no repository ${repository}`);
  const head = refs.heads.find(({ name }) => name === branch);
  if (head == null) return failure(404, `${repository} has no draft ${branch}`);
  const versions = await versionsAt(capabilities, repository, refs.heads.find(({ name }) => name === "main")?.commit);
  const changes = await changesFor(capabilities, repository, head.commit, (video) =>
    draftChangesHref(repository, branch, video),
  );
  if (changes == null) return failure(404, "the changes show when the build passes");
  const video = changes.videos.find(({ id }) => id === videoId);
  if (video == null) return failure(404, `this draft has no video ${videoId}`);
  const state = await stateOf(capabilities, repository, head.commit);
  const href = draftChangesHref(repository, branch, videoId);
  const name = await displayDraftName(capabilities, repository, branch);
  return {
    bar: await barOf(capabilities, request, {
      page: "video",
      repository,
      draft: { branch, name },
      title: video.title,
      href,
    }),
    repository,
    video,
    changes,
    check: state.check,
    from: { label: "In the draft", name, href: draftHref(repository, branch) },
    base: changesFromOf(versions, changes.base),
  };
}

/** The page of the diff of one video of a version. */
async function versionVideoDiffPage(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  repository: string,
  number: number,
  videoId: string,
): Promise<VideoDiffProps | Reply> {
  const refused = await refusedRepository(capabilities, repository);
  if (refused != null) return refused;
  const version = await versionOf(capabilities, repository, number);
  if (version == null) return failure(404, `${repository} has no version ${String(number)}`);
  const changes = await changesFor(
    capabilities,
    repository,
    version.commit,
    (video) => versionChangesHref(repository, version.number, video),
    version,
  );
  if (changes == null) return failure(404, "the changes show when the build passes");
  const video = changes.videos.find(({ id }) => id === videoId);
  if (video == null) return failure(404, `this version has no video ${videoId}`);
  const state = await stateOf(capabilities, repository, version.commit);
  const href = versionChangesHref(repository, version.number, videoId);
  return {
    bar: await barOf(capabilities, request, { page: "video", repository, draft: null, title: video.title, href }),
    repository,
    video,
    changes,
    check: state.check,
    from: { label: "In version", name: String(version.number), href: versionHref(repository, version.number) },
    base: version.number === 1 ? "nothing" : `version ${String(version.number - 1)}`,
  };
}

/** The page of the code browser: the Kumo Artifacts block at a ref and a path of the repository.
 * `tail` is the ref and the path; `search` is the tab of a folder. */
async function codePage(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  repository: string,
  kind: "tree" | "blob",
  tail: string,
  search: { readonly tab?: "files" | "commits" | null | undefined; readonly commit?: string | null | undefined },
): Promise<CodeProps | Reply> {
  const refused = await refusedRepository(capabilities, repository);
  if (refused != null) return refused;
  const refs = await refsOf(capabilities, repository);
  if (refs == null) return failure(404, `there is no repository ${repository}`);
  const { ref, path } = splitCodePath(
    tail,
    refs.map(({ name }) => name),
  );
  if (kind === "blob" && path === "") return failure(404, `${repository} has no file at ${ref}`);
  const commits = kind === "tree" && search.tab === "commits";
  const commit = commits ? search.commit : null;
  const slash = path.lastIndexOf("/");
  const location: CodeLocation = commits
    ? { repo: repository, ref, tab: "commits", ...(commit == null || commit === "" ? {} : { commit }) }
    : kind === "blob"
      ? { repo: repository, ref, tab: "files", path: slash < 0 ? "" : path.slice(0, slash), file: path }
      : { repo: repository, ref, tab: "files", path, file: null };
  return {
    bar: await barOf(capabilities, request, { page: "repository", repository }),
    repository,
    repositoryName: await displayRepositoryName(capabilities, repository),
    location,
  };
}

/** The page of a draft. */
const DRAFT = "/projects/{repository}/drafts/{...branch}";

/** The answer of a refused Publish or Close: the page of the draft, with why. */
async function refusedDraft(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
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
  const noName = cleanName(name) === "" ? { name: "A project needs a name" } : null;
  if (!validRepository(repository)) return { ...noName, id: REPOSITORY_RULE };
  if ((await archivedRepository(capabilities, repository)) != null) {
    return { ...noName, id: `The ID ${repository} is taken by an archived project` };
  }
  using existing = await openRepository(capabilities, repository);
  if (existing != null) return { ...noName, id: `The ID ${repository} is taken by another project` };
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
      const refused = await refusedRepository(capabilities, params.repository);
      if (refused != null) return refused;
      if (params.branch === "main") return redirect(projectHref(params.repository));
      return branchPage(capabilities, request, params.repository, params.branch, null, search.view ?? "changes");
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
      const refs = await cachedRefs(capabilities, repository);
      if (refs == null || !refs.heads.some((head) => head.name === branch)) {
        return failure(404, `${repository} has no draft ${branch}`);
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
        return refusedDraft(capabilities, request, repository, branch, `publish refused: ${result.refused}`);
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
      if ("refused" in result) return failure(409, result.refused);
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

/** The thumbnail PNG of a video of a pipeline, for a signed-in person. */
async function stillPage(
  capabilities: Capabilities<Allowed>,
  request: Request,
  pipelinePart: string,
  videoPart: string,
): Promise<Response> {
  const pipelineId = decodePath(pipelinePart);
  const video = decodePath(videoPart);
  if (pipelineId == null || video == null || pipelineId === "" || video === "") {
    return server.error(capabilities, request, 404, "not found");
  }
  const object = await readThumbnail(capabilities, pipelineId, video);
  if (object == null) return server.error(capabilities, request, 404, "not found");
  return new Response(object.body, {
    headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600" },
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
  if (pathname.startsWith(`${API}/`)) {
    const named = /^\/api\/artifacts\/namespaces\/[^/]+\/repos\/([^/]+)/.exec(pathname)?.[1];
    const name = named == null ? null : decodePath(named);
    if (name != null && (await archivedRepository(capabilities, name)) != null) return text(404, "not found");
    return artifactsHandler(capabilities)(request);
  }
  // A link of an archived repository is gone for everyone, also with no session.
  const segment = /^\/r\/([^/]+)\//.exec(pathname)?.[1];
  const linked = segment == null ? null : decodePath(segment);
  if (linked != null && (await archivedRepository(capabilities, linked)) != null) {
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
