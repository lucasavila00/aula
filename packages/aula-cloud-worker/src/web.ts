// The web app of the app's origin: a reader sees the published videos of every repository and
// of each of its series; a writer also sees the code of each repository, the branches, what a
// branch changes, in the code and in the player, and publishes it. The agent writes every change;
// the web app writes no video. Only levelOf (session.ts) tells a reader from a writer.
//
// Each page is a route here that reads its data and answers an Inertia page (inertia.ts): the
// React component of aula-cloud-client's pages.tsx and its props. Each action (create, delete, Publish) is a
// route that does the work and redirects. The git views are Cloudflare's: the handler of
// @cloudflare/artifacts at /api/artifacts/ serves the reads of the Kumo block and of its hooks,
// and only to a writer (session.ts). Nothing writes through it.
//
// The pages of the domains: Repositories (the front page and each repository), Builds (writer
// only), Deployments (reader pages) and Video (the page of a video link: the app's top bar, then
// the video in a frame of the media origin). A build link goes to its repository, its branch and,
// if it was published, its deployment; a deployment link goes to its build for a writer. Every
// page has the top bar (aula-ui): the name, the breadcrumbs that its visitor can open, and the
// signed-in user.

import { createArtifactsClient } from "@cloudflare/artifacts";
import { type AuthorizeRule, createArtifactsHandler, createBindingTransport } from "@cloudflare/artifacts/server";
import type { TopBarData } from "aula-ui/data";
import {
  branchUrl,
  buildUrl,
  COMMITS_PER_PAGE,
  deploymentUrl,
  repositoryUrl,
  splitCodePath,
  videoLinks,
  type BranchReview,
  type BranchRow,
  type BuildDetail,
  type BuildRow,
  type Check,
  type CodeLocation,
  type CommitDetail,
  type CommitRow,
  type DeploymentRow,
  type Level,
  type PageProps,
  type Pages,
  type Published,
  type PublishRefusal,
  type RepositoryRow,
  type Video,
  type VideoLink,
  type VideosProps,
} from "aula-cloud-core";

import { type Built, readBuild, readRunning, type Running } from "./build.ts";
import { decodePath, type Env, type Settings, text } from "./env.ts";
import { actionFields, away, page as inertiaPage, redirect } from "./inertia.ts";
import { mediaUrl } from "./media-auth.ts";
import {
  archiveRepository,
  archivedRepositories,
  archivedRepository,
  buildOf,
  buildOfSite,
  builds,
  deleteHead,
  deploymentOf,
  deploymentOfBuild,
  deployments,
  type DeploymentRecord,
  headsOf,
  lastVerdictOfBranch,
  verdictAdded,
  verdictOf,
  type VerdictRecord,
  verdictsOfBranchDeleted,
  verdictsOfRepositoryDeleted,
} from "./records.ts";
import {
  deleteBranch,
  descends,
  mainOf,
  makeRepository,
  password,
  REPOSITORY_RULE,
  repository as openRepository,
  validRepository,
} from "./repos.ts";
import { clientCallback } from "./oauth.ts";
import { developerModeOf, updatePreferences } from "./preferences.ts";
import { callback, levelOf, login, logout, sessionEmail, sessionUser, signedOut, webSignIn } from "./session.ts";
import { fileJson, readSite } from "./site.ts";
import { MANIFEST, SITE_LIST } from "./upload.ts";

/** The namespace of the binding ARTIFACTS, as the handler and the block name it. */
const NAMESPACE = "default";
const API = "/api/artifacts";

/** The handler of the reads of the git views, one for each binding. */
const handlers = new WeakMap<Artifacts, (request: Request) => Promise<Response>>();

function artifactsHandler(env: Env, config: Settings): (request: Request) => Promise<Response> {
  const found = handlers.get(env.ARTIFACTS);
  if (found != null) return found;
  const reads: AuthorizeRule = async (request) =>
    (await levelOf(request, config)) === "writer" ? true : { allowed: false, status: 401, message: "sign in again" };
  const handler = createArtifactsHandler({
    namespaces: { [NAMESPACE]: env.ARTIFACTS },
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
  handlers.set(env.ARTIFACTS, handler);
  return handler;
}

/** The result of the check of a commit. */
const check = (built: Built | null | undefined, running?: Running | null | undefined): Check =>
  built == null
    ? { state: "building", ...(running == null ? {} : { step: running.step }) }
    : "errors" in built
      ? { state: "failed", errors: built.errors }
      : { state: "passed" };

const foldersOf = (built: Built | null | undefined): readonly string[] =>
  built == null || "errors" in built ? [] : built.videos;

/** The videos of the build of a commit of a repository, with the title and the description of the
 * aula-bundle.json of each, and their links: of the commit, or of main (published) when `commit`
 * is null. */
async function videosOf(
  env: Env,
  config: Settings,
  repository: string,
  built: Built | null | undefined,
  commit: string | null | undefined,
): Promise<Video[]> {
  if (built == null || "errors" in built) return [];
  const links = videoLinks(config.app, repository, built.videos, commit);
  const site = await readSite(env.BUNDLES, built.site);
  return Promise.all(
    built.videos.map(async (video, at): Promise<Video> => {
      // The check of the site (storeSite, upload.ts) let in only a manifest with a title, a
      // description and a chapter count.
      const manifest =
        site == null
          ? null
          : await fileJson<{
              title: string;
              description: string | null | undefined;
              chapters: number;
            }>(env.BUNDLES, site, `${video}/${MANIFEST}`);
      if (manifest == null) throw new Error(`the site ${built.site} has no ${MANIFEST} for ${video}`);
      const { title, description, chapters } = manifest;
      return { video, title, description, chapters, link: links[at] ?? "" };
    }),
  );
}

/** The published videos of a repository: the build of its main, by series (its site list). */
async function publishedOf(
  env: Env,
  config: Settings,
  repository: string,
  refs: readonly { readonly name: string; readonly commit: string }[],
): Promise<Published> {
  const main = refs.find(({ name }) => name === "main")?.commit;
  const built = main == null ? null : await readBuild(env.BUNDLES, repository, main);
  if (built == null || "errors" in built) return { kind: "series", series: [] };
  const videos = await videosOf(env, config, repository, built, null);
  const site = await readSite(env.BUNDLES, built.site);
  const path = site == null ? undefined : Object.keys(site.files).find((one) => SITE_LIST.test(one));
  // The check of the site (storeSite, upload.ts) let in only a site list with a root and its series.
  const list =
    site == null || path == null
      ? null
      : await fileJson<{
          right: { root: Published["kind"]; series: { title: string; videos: { id: string }[] }[] };
        }>(env.BUNDLES, site, path);
  if (list == null) throw new Error(`the site ${built.site} has no site list`);
  return {
    kind: list.right.root,
    series: list.right.series
      .map(({ title, videos: ids }) => ({
        title,
        videos: ids.flatMap(({ id }) => videos.filter((video) => video.video === id)),
      }))
      .filter((series) => series.videos.length > 0),
  };
}

/** A link of the trail of the top bar. */
interface Crumb {
  readonly label: string;
  readonly href: string;
}

const shortCommit = (commit: string): string => commit.slice(0, 7);

/** A time, relative to now: "just now", "3 min ago", "2 h ago", "4 d ago". */
const relativeTime = (time: string): string => {
  const at = Date.parse(time);
  if (Number.isNaN(at)) return time;
  const seconds = Math.max(0, Math.floor((Date.now() - at) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${String(minutes)} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${String(hours)} h ago`;
  return `${String(Math.floor(hours / 24))} d ago`;
};

/** A page, with the level of the visitor and the top bar: its name, its home, the trail and the
 * current breadcrumb, the signed-in user, its email and developer mode, and the link to sign in
 * when there is none. A reader has no user. */
const page = async <Name extends keyof Pages>(
  request: Request,
  env: Env,
  level: Level,
  component: Name,
  props: Omit<Pages[Name], keyof PageProps>,
  trail: readonly Crumb[],
  current: string,
): Promise<Response> => {
  const url = new URL(request.url);
  const signedIn = level === "writer";
  const user = signedIn ? sessionUser(request) : "";
  const email = signedIn ? sessionEmail(request) : null;
  const developerMode = signedIn && user !== "" ? await developerModeOf(env.DB, user) : false;
  const bar: TopBarData = {
    name: "aula-cloud",
    home: "/",
    trail,
    user: user === "" ? null : user,
    email,
    developerMode,
    signIn: signedIn ? null : `/login?next=${encodeURIComponent(url.pathname + url.search)}`,
  };
  // TypeScript cannot prove that the shared fields plus the route props are Pages[Name].
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the wrapper adds PageProps, and the route already typed the rest as Omit<Pages[Name], keyof PageProps>
  return inertiaPage(request, component, { level, bar, current, ...props } as Pages[Name]);
};

/** The head of each branch of a repository (main too), from D1, or null when there is no
 * repository. */
async function refsOf(env: Env, repository: string): Promise<{ name: string; commit: string }[] | null | undefined> {
  using repo = await openRepository(env.ARTIFACTS, repository);
  if (repo == null) return null;
  return (await headsOf(env.DB, repository)).map(({ branch, commit }) => ({ name: branch, commit }));
}

/** How many commits of `branch` come after `older`, newest first in its history. */
async function newerCommits(env: Env, repository: string, branch: string, older: string): Promise<number> {
  using repo = await openRepository(env.ARTIFACTS, repository);
  if (repo == null) return 1;
  const limit = 100;
  let offset = 0;
  let count = 0;
  for (;;) {
    const log = await repo.log({ ref: branch, limit, offset });
    for (const { hash } of log) {
      if (hash === older) return count;
      count += 1;
    }
    if (log.length < limit) return Math.max(count, 1);
    offset += limit;
  }
}

/** The props of a verdict from its D1 row. */
const verdictProps = ({ commit, author, verdict, created }: VerdictRecord) => ({
  commit,
  author,
  verdict,
  created,
});

/** The repositories, with no archived repository. */
async function repositories(env: Env): Promise<string[]> {
  const names: string[] = [];
  let cursor: string | null | undefined;
  do {
    const listed = await env.ARTIFACTS.list(cursor == null ? { limit: 200 } : { limit: 200, cursor });
    names.push(...listed.repos.map(({ name }) => name));
    cursor = listed.cursor;
  } while (cursor != null);
  const archived = new Set(await archivedRepositories(env.DB));
  return names.filter((name) => !archived.has(name)).toSorted((a, b) => a.localeCompare(b));
}

/** The page of the published videos of each repository: the videos of the build of its main. */
async function videosPage(
  request: Request,
  env: Env,
  config: Settings,
  level: Level,
  errors: VideosProps["errors"],
): Promise<Response> {
  const heads = await headsOf(env.DB);
  const byRepository = new Map<string, { name: string; commit: string }[]>();
  for (const { repository, branch, commit } of heads) {
    const refs = byRepository.get(repository) ?? [];
    refs.push({ name: branch, commit });
    byRepository.set(repository, refs);
  }
  const rows: RepositoryRow[] = await Promise.all(
    (await repositories(env)).map(async (repository) => {
      const { kind, series } = await publishedOf(env, config, repository, byRepository.get(repository) ?? []);
      return {
        repository,
        series: kind === "library" ? series.length : null,
        videos: series.flatMap((one) => one.videos),
      };
    }),
  );
  const props = { repositories: rows, errors };
  return page(request, env, level, "Videos", props, [], "Repositories");
}

/** The page of a repository: the published videos of its main, by series. */
async function mainPage(
  request: Request,
  env: Env,
  config: Settings,
  level: Level,
  repository: string,
): Promise<Response> {
  const refs = await refsOf(env, repository);
  if (refs == null) return text(404, `there is no repository ${repository}`);
  const { kind, series } = await publishedOf(env, config, repository, refs);
  const props = { repository, kind, series };
  return page(request, env, level, "Repository", props, [], repository);
}

/** The page of the published videos of a repository, when a link has no video at its root. */
const repositoryPage = (repository: string): Response =>
  new Response(null, { status: 302, headers: { Location: repositoryUrl(repository) } });

/** The trail of the top bar of a video page: the pages that its visitor can open (ADR 25). */
async function videoTrail(env: Env, site: string, signedIn: boolean): Promise<readonly Crumb[]> {
  const build = await buildOfSite(env.DB, site);
  if (build == null) throw new Error(`the site ${site} has no build`);
  const trail: Crumb[] = [{ label: build.repository, href: repositoryUrl(build.repository) }];
  const deployment = await deploymentOfBuild(env.DB, build.id);
  if (deployment != null) trail.push({ label: "published", href: deploymentUrl(deployment.id) });
  if (signedIn) {
    if (deployment == null) trail.push({ label: build.branch, href: branchUrl(build.repository, build.branch) });
    trail.push({ label: shortCommit(build.commit), href: buildUrl(build.id) });
  }
  return trail;
}

/** The page of a video link: /r/<repository>/@<commit>/<video>/ plays the build of a commit,
 * /r/<repository>/<video>/ the build of main. The page is the app's: the top bar, then the video
 * in a frame of the media origin (with a single-use grant when the visitor or install needs one). */
async function videoLinkPage(
  request: Request,
  env: Env,
  config: Settings,
  level: Level,
  repository: string,
  commit: string | null | undefined,
  path: string,
): Promise<Response> {
  const video = path.replace(/\/$/, "");
  if (path !== "" && !path.endsWith("/")) return text(404, "no video at this link");
  if (!validRepository(repository)) return text(404, REPOSITORY_RULE);
  const at = commit ?? (await mainOf(env.DB, repository));
  if (at == null) return text(404, `${repository} has no published video`);
  const build = await readBuild(env.BUNDLES, repository, at);
  if (build == null) return text(404, `${at} has no build yet`);
  if ("errors" in build || !build.videos.includes(video)) {
    if (commit == null && path === "") return repositoryPage(repository);
    return text(404, "no video at this link");
  }
  const site = await readSite(env.BUNDLES, build.site);
  if (site == null) return text(404, "no video at this link");
  const manifest = await fileJson<{ title: string }>(env.BUNDLES, site, `${video}/${MANIFEST}`);
  if (manifest == null) throw new Error(`the site ${build.site} has no ${MANIFEST} for ${video}`);
  const signedIn = level === "writer";
  const user = signedIn ? sessionUser(request) : null;
  const frame = await mediaUrl(env.OAUTH_KV, config, build.site, `${video}/`, user);
  const trail = await videoTrail(env, build.site, signedIn);
  const props = { repository, video, title: manifest.title, frame };
  return page(request, env, level, "Video", props, trail, manifest.title);
}

/** The page of the branches of a repository (not main): the last commit of each, and its check. */
async function branchesPage(request: Request, env: Env, repository: string): Promise<Response> {
  const refs = await refsOf(env, repository);
  if (refs == null) return text(404, `there is no repository ${repository}`);
  const client = createArtifactsClient({
    transport: createBindingTransport({ namespaces: { [NAMESPACE]: env.ARTIFACTS } }),
  });
  const rows: BranchRow[] = [];
  for (const { name, commit } of refs.filter((ref) => ref.name !== "main")) {
    const { author, authoredAt, message } = await client.getCommit(NAMESPACE, repository, commit);
    rows.push({
      name,
      commit,
      message: message.split("\n")[0] ?? "",
      author: author.name,
      time: authoredAt,
      check: check(await readBuild(env.BUNDLES, repository, commit)),
    });
  }
  const props = {
    repository,
    branches: rows.toSorted((a, b) => a.name.localeCompare(b.name)),
  };
  return page(
    request,
    env,
    "writer",
    "Branches",
    props,
    [{ label: repository, href: repositoryUrl(repository) }],
    "Branches",
  );
}

/** The history of a branch, newest first, a page of 30 commits: the commit, its author and time,
 * and the state of its build (its build JSON in R2, or its running step). The icon of each video
 * and the links are those of the build of the commit. */
async function commitsPage(
  request: Request,
  url: URL,
  env: Env,
  level: Level,
  repository: string,
  branch: string,
): Promise<Response> {
  const refs = await refsOf(env, repository);
  if (refs == null) return text(404, `there is no repository ${repository}`);
  if (!refs.some(({ name }) => name === branch)) return text(404, `${repository} has no branch ${branch}`);
  const offsetText = url.searchParams.get("offset");
  const parsed = Number(offsetText ?? "0");
  const offset = Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
  using repo = await openRepository(env.ARTIFACTS, repository);
  if (repo == null) return text(404, `there is no repository ${repository}`);
  const log = await repo.log({ ref: branch, limit: COMMITS_PER_PAGE + 1, offset });
  const hasMore = log.length > COMMITS_PER_PAGE;
  const commits: CommitRow[] = await Promise.all(
    log.slice(0, COMMITS_PER_PAGE).map(async ({ hash, message, author, authoredAt }) => {
      const built = await readBuild(env.BUNDLES, repository, hash);
      const running = built == null ? await readRunning(env.BUNDLES, repository, hash) : null;
      return {
        hash,
        message,
        author: author.name,
        time: new Date(authoredAt * 1000).toISOString(),
        check: check(built, running),
      };
    }),
  );
  const props = { repository, branch, commits, offset, hasMore };
  return page(
    request,
    env,
    level,
    "Commits",
    props,
    [
      { label: repository, href: repositoryUrl(repository) },
      ...(branch === "main" ? [] : [{ label: branch, href: branchUrl(repository, branch) }]),
    ],
    "Commits",
  );
}

/** Whether a commit of the history of main is in main's own history: a reader sees only main. */
async function commitInMain(env: Env, repository: string, commit: string, main: string): Promise<boolean> {
  if (commit === main) return true;
  using repo = await openRepository(env.ARTIFACTS, repository);
  if (repo == null) return false;
  const token = await repo.createToken("read", 60);
  const allowed = await descends(
    (await repo.info()).remote,
    { username: "x", password: password(token) },
    commit,
    main,
  );
  await repo.revokeToken(token.id);
  return allowed;
}

/** The page of one commit: its message, author and time, the state of its build, and its videos
 * when the build passed. The code diff against its parent is loaded by the web app (Kumo's
 * Artifacts diff view) only with developer mode on, as on the Code tab. */
async function commitPage(
  request: Request,
  env: Env,
  config: Settings,
  level: Level,
  repository: string,
  sha: string,
): Promise<Response> {
  if (!/^[0-9a-f]{40}$/.test(sha)) return text(404, "not found");
  using repo = await openRepository(env.ARTIFACTS, repository);
  if (repo == null) return text(404, `there is no repository ${repository}`);
  const commit = await repo.readCommit(sha);
  if (commit == null) return text(404, `there is no commit ${sha} in ${repository}`);
  const built = await readBuild(env.BUNDLES, repository, sha);
  const running = built == null ? await readRunning(env.BUNDLES, repository, sha) : null;
  const videos: Video[] =
    built != null && !("errors" in built) ? await videosOf(env, config, repository, built, sha) : [];
  const detail: CommitDetail = {
    hash: commit.hash,
    message: commit.message,
    author: commit.author.name,
    time: new Date(commit.authoredAt * 1000).toISOString(),
    check: check(built, running),
    videos: videos.map(({ video, title, link }): VideoLink => ({ video, title, link })),
  };
  const props = { repository, commit: detail };
  return page(
    request,
    env,
    level,
    "Commit",
    props,
    [{ label: repository, href: repositoryUrl(repository) }],
    shortCommit(commit.hash),
  );
}

/** The page of a branch: its diff against main (the hooks of the Artifacts SDK), its check, and
 * its videos beside those of main. `refused` is why Publish refused. */
async function branchPage(
  request: Request,
  env: Env,
  config: Settings,
  repository: string,
  branch: string,
  refused: PublishRefusal | null | undefined,
): Promise<Response> {
  const refs = await refsOf(env, repository);
  if (refs == null) return text(404, `there is no repository ${repository}`);
  const commit = refs.find(({ name }) => name === branch)?.commit;
  if (commit == null) return text(404, `${repository} has no branch ${branch}`);
  const main = refs.find(({ name }) => name === "main")?.commit;
  const built = await readBuild(env.BUNDLES, repository, commit);
  const head = await verdictOf(env.DB, repository, branch, commit);
  let review: BranchReview;
  if (head != null) {
    review = { state: "head", verdict: verdictProps(head) };
  } else {
    const last = await lastVerdictOfBranch(env.DB, repository, branch);
    review =
      last == null
        ? { state: "none" }
        : {
            state: "newer",
            verdict: verdictProps(last),
            newer: await newerCommits(env, repository, branch, last.commit),
          };
  }
  const mainBuilt = main == null ? null : await readBuild(env.BUNDLES, repository, main);
  const published = foldersOf(mainBuilt);
  const mains = videoLinks(config.app, repository, published, null);
  const branchSite = built != null && !("errors" in built) ? built.site : null;
  const mainSite = mainBuilt != null && !("errors" in mainBuilt) ? mainBuilt.site : null;
  const user = sessionUser(request);
  const videos = await Promise.all(
    (await videosOf(env, config, repository, built, commit)).map(async (video) => {
      const at = published.indexOf(video.video);
      return {
        ...video,
        main: at < 0 ? undefined : mains[at],
        frame: branchSite == null ? "" : await mediaUrl(env.OAUTH_KV, config, branchSite, `${video.video}/`, user),
        mainFrame:
          at < 0 || mainSite == null ? null : await mediaUrl(env.OAUTH_KV, config, mainSite, `${video.video}/`, user),
      };
    }),
  );
  const props = {
    repository,
    branch,
    commit,
    main,
    check: check(built),
    review,
    videos,
    refused,
  };
  return page(
    request,
    env,
    "writer",
    "Branch",
    props,
    [
      { label: repository, href: repositoryUrl(repository) },
      { label: "Branches", href: `${repositoryUrl(repository)}/branches` },
    ],
    branch,
  );
}

/** The page of the builds: every build newest first, or the builds of a repository when
 * `repository` is given. A writer page. */
async function buildsPage(
  request: Request,
  url: URL,
  env: Env,
  level: Level,
  repository: string | null | undefined,
): Promise<Response> {
  if (repository != null && (await refsOf(env, repository)) == null) {
    return text(404, `there is no repository ${repository}`);
  }
  const before = url.searchParams.get("before");
  const archived = repository == null ? new Set(await archivedRepositories(env.DB)) : new Set<string>();
  const rows = (
    await builds(env.DB, {
      repository,
      before: before == null || before === "" ? null : before,
    })
  ).filter((build) => !archived.has(build.repository));
  const listed: BuildRow[] = await Promise.all(
    rows.map(async (build) => {
      const deployment = await deploymentOfBuild(env.DB, build.id);
      return {
        ...build,
        time: relativeTime(build.started_at),
        deployment: deployment == null ? null : deployment.id,
      };
    }),
  );
  const props = { builds: listed };
  if (repository == null) return page(request, env, level, "Builds", { ...props, repository }, [], "Builds");
  return page(
    request,
    env,
    level,
    "RepositoryBuilds",
    { ...props, repository },
    [{ label: repository, href: repositoryUrl(repository) }],
    "Builds",
  );
}

/** The page of one build: its state, the step that failed and the errors (R2), its video links,
 * and its deployment if it has one. A writer page. */
async function buildPage(request: Request, env: Env, config: Settings, id: string): Promise<Response> {
  const build = await buildOf(env.DB, id);
  if (build == null) return text(404, "not found");
  if ((await archivedRepository(env.DB, build.repository)) != null) return text(404, "not found");
  const built = await readBuild(env.BUNDLES, build.repository, build.commit);
  const errors = built != null && "errors" in built ? built.errors : null;
  const videos = await videosOf(env, config, build.repository, built, build.commit);
  const deployment = await deploymentOfBuild(env.DB, build.id);
  const detail: BuildDetail = {
    ...build,
    time: relativeTime(build.started_at),
    endedTime: build.ended_at == null ? null : relativeTime(build.ended_at),
    errors,
    videos: videos.map(({ video, title, link }): VideoLink => ({ video, title, link })),
    deployment:
      deployment == null ? null : { id: deployment.id, user: deployment.user, via: deployment.via, at: deployment.at },
  };
  const props = { build: detail };
  return page(
    request,
    env,
    "writer",
    "Build",
    props,
    [
      { label: build.repository, href: repositoryUrl(build.repository) },
      { label: build.branch, href: branchUrl(build.repository, build.branch) },
    ],
    shortCommit(build.commit),
  );
}

/** The page of the deployments: every publish newest first, or those of a repository when
 * `repository` is given. A reader page; the build link is only for a writer. */
async function deploymentsPage(
  request: Request,
  url: URL,
  env: Env,
  config: Settings,
  level: Level,
  repository: string | null | undefined,
): Promise<Response> {
  if (repository != null && (await refsOf(env, repository)) == null) {
    return text(404, `there is no repository ${repository}`);
  }
  const beforeText = url.searchParams.get("before");
  const before = beforeText != null && /^\d+$/.test(beforeText) ? Number(beforeText) : null;
  const archived = repository == null ? new Set(await archivedRepositories(env.DB)) : new Set<string>();
  const rows = (await deployments(env.DB, { repository, before })).filter(
    (deployment) => !archived.has(deployment.repository),
  );
  const listed: DeploymentRow[] = await Promise.all(
    rows.map(async (deployment) => {
      const built = await readBuild(env.BUNDLES, deployment.repository, deployment.commit);
      const videos = await videosOf(env, config, deployment.repository, built, null);
      return {
        ...deployment,
        time: relativeTime(deployment.at),
        videos: videos.map(({ video, title, link }): VideoLink => ({ video, title, link })),
      };
    }),
  );
  const props = { deployments: listed };
  if (repository == null) {
    return page(request, env, level, "Deployments", { ...props, repository }, [], "Deployments");
  }
  return page(
    request,
    env,
    level,
    "RepositoryDeployments",
    { ...props, repository },
    [{ label: repository, href: repositoryUrl(repository) }],
    "Deployments",
  );
}

/** The page of one deployment: the repository, the commit that became main, the user, the time,
 * the published videos, and its build (a writer only sees the link). A reader page. */
async function deploymentPage(
  request: Request,
  env: Env,
  config: Settings,
  level: Level,
  idText: string,
): Promise<Response> {
  if (!/^\d+$/.test(idText)) return text(404, "not found");
  const deployment: DeploymentRecord | null | undefined = await deploymentOf(env.DB, Number(idText));
  if (deployment == null) return text(404, "not found");
  if ((await archivedRepository(env.DB, deployment.repository)) != null) return text(404, "not found");
  const built = await readBuild(env.BUNDLES, deployment.repository, deployment.commit);
  const videos = await videosOf(env, config, deployment.repository, built, null);
  const row: DeploymentRow = {
    ...deployment,
    time: relativeTime(deployment.at),
    videos: videos.map(({ video, title, link }): VideoLink => ({ video, title, link })),
  };
  const props = { deployment: row };
  return page(
    request,
    env,
    level,
    "Deployment",
    props,
    [{ label: deployment.repository, href: repositoryUrl(deployment.repository) }],
    shortCommit(deployment.commit),
  );
}

/** The page of the code browser: the Kumo Artifacts block at a ref and a path of the repository. */
async function codePage(
  request: Request,
  env: Env,
  url: URL,
  level: Level,
  repository: string,
  kind: "tree" | "blob",
  tail: string | null | undefined,
): Promise<Response> {
  const refs = await refsOf(env, repository);
  if (refs == null) return text(404, `there is no repository ${repository}`);
  const decoded = tail == null ? "" : decodePath(tail);
  if (decoded == null) return text(404, "not a path");
  const { ref, path } = splitCodePath(
    decoded,
    refs.map(({ name }) => name),
  );
  if (kind === "blob" && path === "") return text(404, `${repository} has no file at ${ref}`);
  const commits = kind === "tree" && url.searchParams.get("tab") === "commits";
  const commit = commits ? url.searchParams.get("commit") : null;
  const slash = path.lastIndexOf("/");
  const location: CodeLocation = commits
    ? { repo: repository, ref, tab: "commits", ...(commit == null || commit === "" ? {} : { commit }) }
    : kind === "blob"
      ? { repo: repository, ref, tab: "files", path: slash < 0 ? "" : path.slice(0, slash), file: path }
      : { repo: repository, ref, tab: "files", path, file: null };
  const props = { repository, location };
  return page(request, env, level, "Code", props, [{ label: repository, href: repositoryUrl(repository) }], "Code");
}

/** The routes of the web app, or null when the path is none of them. */
export async function web(
  request: Request,
  url: URL,
  env: Env,
  config: Settings,
): Promise<Response | null | undefined> {
  const { pathname } = url;
  if (pathname === "/login") return login(url, config);
  if (pathname === "/callback") {
    return webSignIn(request, url) ? callback(request, url, config) : clientCallback(request, url, env, config);
  }
  if (pathname === "/signed-out") return signedOut(config);
  if (pathname === "/api/preferences") {
    const level = await levelOf(request, config);
    return updatePreferences(request, env, config.app.origin, level === "writer" ? sessionUser(request) : null);
  }
  if (pathname.startsWith(`${API}/`)) {
    // A reader gets the answer of no route, not 403, so branch names do not leak.
    if ((await levelOf(request, config)) === "reader") return text(404, "not found");
    const named = /^\/api\/artifacts\/namespaces\/[^/]+\/repos\/([^/]+)/.exec(pathname)?.[1];
    const name = named == null ? null : decodePath(named);
    if (name != null && (await archivedRepository(env.DB, name)) != null) return text(404, "not found");
    return artifactsHandler(env, config)(request);
  }
  const buildRoute = /^\/builds(?:\/([^/]+))?$/.exec(pathname);
  const deploymentRoute = /^\/deployments(?:\/([^/]+))?$/.exec(pathname);
  const repositoryRoute =
    /^\/repositories(?:\/([^/]+)(?:\/(branches|tree|blob|builds|commits|commit|deployments|verdict)(?:\/(.+))?)?)?$/.exec(
      pathname,
    );
  const app =
    pathname === "/" ||
    pathname === "/logout" ||
    pathname === "/repositories" ||
    pathname.startsWith("/repositories/") ||
    pathname.startsWith("/builds") ||
    pathname.startsWith("/deployments") ||
    pathname.startsWith("/r/");
  if (!app) return null;
  const method = request.method;
  const builtRoute = /^\/r\/([^/]+)\/(?:@([0-9a-f]{40})\/)?(.*)$/.exec(pathname);
  if (builtRoute?.[1] != null && (await archivedRepository(env.DB, builtRoute[1])) != null) {
    return text(404, `the repository ${builtRoute[1]} is archived`);
  }
  const level = await levelOf(request, config);
  if (level == null) return away(request, `/login?next=${encodeURIComponent(pathname)}`);
  if (builtRoute?.[1] != null) {
    if (method !== "GET" && method !== "HEAD") return text(405, "get a video with GET");
    return videoLinkPage(request, env, config, level, builtRoute[1], builtRoute[2], builtRoute[3] ?? "");
  }
  if (level === "reader") {
    if (method !== "GET") return text(404, "not found");
    if (pathname === "/") return videosPage(request, env, config, level, {});
    if (deploymentRoute != null) {
      const id = deploymentRoute[1];
      if (id == null) return deploymentsPage(request, url, env, config, level, null);
      const decoded = decodePath(id);
      if (decoded == null) return text(404, "not found");
      return deploymentPage(request, env, config, level, decoded);
    }
    const repository = repositoryRoute?.[1];
    if (repository != null) {
      if (!validRepository(repository)) return text(404, REPOSITORY_RULE);
      if ((await archivedRepository(env.DB, repository)) != null) {
        return text(404, `there is no repository ${repository}`);
      }
      if (repositoryRoute?.[2] == null) return mainPage(request, env, config, level, repository);
      if (repositoryRoute[2] === "deployments" && repositoryRoute?.[3] == null) {
        return deploymentsPage(request, url, env, config, level, repository);
      }
      // A reader sees the history of main only: the history and each commit of main.
      if (repositoryRoute[2] === "commits" && repositoryRoute[3] != null) {
        const branch = decodePath(repositoryRoute[3]);
        if (branch === "main") return commitsPage(request, url, env, level, repository, "main");
        return text(404, "not found");
      }
      if (repositoryRoute[2] === "commit" && repositoryRoute[3] != null) {
        const sha = decodePath(repositoryRoute[3]);
        if (sha == null || !/^[0-9a-f]{40}$/.test(sha)) return text(404, "not found");
        const refs = await refsOf(env, repository);
        if (refs == null) return text(404, `there is no repository ${repository}`);
        const main = refs.find(({ name }) => name === "main")?.commit;
        if (main == null || !(await commitInMain(env, repository, sha, main))) return text(404, "not found");
        return commitPage(request, env, config, level, repository, sha);
      }
    }
    // A reader gets 404, not 403, for a writer page, so branch names do not leak.
    return text(404, "not found");
  }
  // An action comes from a page of the app: a cookie of another site's request does nothing.
  if (method !== "GET" && method !== "HEAD" && request.headers.get("Origin") !== config.app.origin) {
    return text(403, "an action of the web app comes from its own pages");
  }
  if (pathname === "/logout") return method === "POST" ? logout(request, config) : text(405, "sign out with POST");
  if (pathname === "/") {
    return method === "GET" ? videosPage(request, env, config, level, {}) : text(405, "not an action of the web app");
  }
  if (pathname === "/repositories") {
    if (method === "POST") {
      const fields = await actionFields(request, ["name"]);
      const name = fields.get("name") ?? "";
      if (!validRepository(name)) return videosPage(request, env, config, level, { name: REPOSITORY_RULE });
      if ((await archivedRepository(env.DB, name)) != null) {
        return videosPage(request, env, config, level, { name: `the repository ${name} is archived` });
      }
      using existing = await openRepository(env.ARTIFACTS, name);
      if (existing == null) {
        using repo = await makeRepository(env.ARTIFACTS, name);
        await deleteHead(env.DB, name);
        await verdictsOfRepositoryDeleted(env.DB, name);
      }
      return redirect(repositoryUrl(name));
    }
    return text(405, "not an action of the web app");
  }
  if (buildRoute != null) {
    if (method !== "GET") return text(405, "not an action of the web app");
    const id = buildRoute[1];
    if (id == null) return buildsPage(request, url, env, level, null);
    const decoded = decodePath(id);
    if (decoded == null) return text(404, "not found");
    return buildPage(request, env, config, decoded);
  }
  if (deploymentRoute != null) {
    if (method !== "GET") return text(405, "not an action of the web app");
    const id = deploymentRoute[1];
    if (id == null) return deploymentsPage(request, url, env, config, level, null);
    const decoded = decodePath(id);
    if (decoded == null) return text(404, "not found");
    return deploymentPage(request, env, config, level, decoded);
  }
  const repository = repositoryRoute?.[1];
  if (repository == null) return text(404, "not found");
  if (!validRepository(repository)) return text(404, REPOSITORY_RULE);
  const section = repositoryRoute?.[2];
  const tail = repositoryRoute?.[3];
  if ((await archivedRepository(env.DB, repository)) != null) {
    if (method === "POST" && section === "branches" && tail != null) {
      return text(403, `the repository ${repository} is archived`);
    }
    return text(404, `there is no repository ${repository}`);
  }
  if (section == null) {
    if (method === "GET") return mainPage(request, env, config, level, repository);
    if (method === "DELETE") {
      await archiveRepository(env.DB, repository, sessionUser(request));
      return redirect("/");
    }
    return text(405, "not an action of the web app");
  }
  if (section === "tree" || section === "blob") {
    if (method !== "GET") return text(405, "not an action of the web app");
    return codePage(request, env, url, level, repository, section, tail);
  }
  if (section === "builds") {
    if (tail != null) return text(404, "not found");
    if (method !== "GET") return text(405, "not an action of the web app");
    return buildsPage(request, url, env, level, repository);
  }
  if (section === "deployments") {
    if (tail != null) return text(404, "not found");
    if (method !== "GET") return text(405, "not an action of the web app");
    return deploymentsPage(request, url, env, config, level, repository);
  }
  if (section === "verdict") {
    if (tail != null) return text(404, "not found");
    if (method !== "POST") return text(405, "save a verdict with POST");
    const fields = await actionFields(request, ["branch", "commit", "verdict"]);
    const branch = fields.get("branch") ?? "";
    const commit = fields.get("commit") ?? "";
    const verdict = fields.get("verdict") ?? "";
    if (branch === "" || branch === "main") return text(400, "a verdict is for a branch that is not main");
    if (verdict !== "approved" && verdict !== "changes") {
      return text(400, 'the verdict must be "approved" or "changes"');
    }
    const head = (await refsOf(env, repository))?.find(({ name }) => name === branch)?.commit;
    if (head == null) return text(404, `${repository} has no branch ${branch}`);
    if (commit !== "" && commit !== head) return text(409, "the branch moved: load the branch page again");
    await verdictAdded(env.DB, { repository, branch, commit: head, author: sessionUser(request), verdict });
    return redirect(branchUrl(repository, branch));
  }
  if (section === "commits") {
    if (tail == null) return text(404, "not found");
    if (method !== "GET") return text(405, "not an action of the web app");
    const branch = decodePath(tail);
    if (branch == null) return text(404, "not a branch");
    return commitsPage(request, url, env, level, repository, branch);
  }
  if (section === "commit") {
    if (tail == null) return text(404, "not found");
    if (method !== "GET") return text(405, "not an action of the web app");
    const sha = decodePath(tail);
    if (sha == null) return text(404, "not found");
    return commitPage(request, env, config, level, repository, sha);
  }
  if (tail == null) {
    return method === "GET" ? branchesPage(request, env, repository) : text(405, "not an action of the web app");
  }
  const name = decodePath(tail);
  if (name == null) return text(404, "not a branch");
  if (name === "main") return redirect(repositoryUrl(repository));
  if (method === "GET") return branchPage(request, env, config, repository, name, null);
  if (method === "DELETE") {
    const commit = (await refsOf(env, repository))?.find((one) => one.name === name)?.commit;
    if (commit != null) {
      using repo = await openRepository(env.ARTIFACTS, repository);
      if (repo != null && (await deleteBranch(repo, name, commit))) {
        await deleteHead(env.DB, repository, name);
        await verdictsOfBranchDeleted(env.DB, repository, name);
      }
    }
    return redirect(`${repositoryUrl(repository)}/branches`);
  }
  if (method === "POST") {
    // Publish: the commit that the page showed. Only Publish moves main (the MCP tool publish).
    const fields = await actionFields(request, ["commit"]);
    const commit = fields.get("commit") ?? "";
    if (!/^[0-9a-f]{40}$/.test(commit)) return text(400, "Publish needs the whole commit id");
    const result = await env.BUILDER.getByName(`publish:${repository}`).publish(
      repository,
      commit,
      sessionUser(request),
      "web",
    );
    if ("refused" in result) {
      const refused: PublishRefusal =
        result.approval == null ? { message: `publish refused: ${result.refused}` } : { approval: result.approval };
      return branchPage(request, env, config, repository, name, refused);
    }
    return redirect(repositoryUrl(repository));
  }
  return text(405, "not an action of the web app");
}
