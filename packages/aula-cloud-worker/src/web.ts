// The web app of the app's origin: a reader sees the published videos of every repository and
// of each of its series; a writer also sees the code of each repository, the branches, what a
// branch changes, in the code and in the player, and publishes it. The agent writes every change;
// the web app writes no video. Only levelOf (session.ts) tells a reader from a writer.
//
// Each page is a route here that reads its data and answers an Inertia page (inertia.ts): the
// React component of web/pages.tsx and its props. Each action (create, delete, Publish) is a
// route that does the work and redirects. The git views are Cloudflare's: the handler of
// @cloudflare/artifacts at /api/artifacts/ serves the reads of the Kumo block and of its hooks,
// and only to a writer (session.ts). Nothing writes through it.
//
// The pages of the domains: Repositories (the front page and each repository), Builds (writer
// only) and Deployments (reader pages). A build link goes to its repository, its branch and, if
// it was published, its deployment; a deployment link goes to its build for a writer. Every page
// has the top bar (aula-ui): the name, the breadcrumbs that its visitor can open, and the
// signed-in user.

import { createArtifactsClient } from "@cloudflare/artifacts";
import { type AuthorizeRule, createArtifactsHandler, createBindingTransport } from "@cloudflare/artifacts/server";
import type { TopBarData } from "aula-ui/data";

import { type Built, readBuild, videoLinks } from "./build.ts";
import { decodePath, type Env, type Settings, text } from "./env.ts";
import { away, page as inertiaPage, type Props, redirect } from "./inertia.ts";
import { buildOf, builds, deploymentOf, deploymentOfBuild, deployments, type DeploymentRecord } from "./records.ts";
import {
  branches,
  deleteBranch,
  makeRepository,
  REPOSITORY_RULE,
  repository as openRepository,
  validRepository,
} from "./repos.ts";
import { callback, levelOf, login, logout, sessionUser, signedOut, type Level } from "./session.ts";
import { MANIFEST, SITE_LIST } from "./upload.ts";

/** The namespace of the binding ARTIFACTS, as the handler and the block name it. */
const NAMESPACE = "default";
const API = "/api/artifacts";
const BRANCH = "refs/heads/";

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

/** The result of the check of a commit: its build (npm ci, aula check, aula site). */
type Check =
  | { readonly state: "building" }
  | { readonly state: "passed" }
  | { readonly state: "failed"; readonly errors: string };

const check = (built: Built | null | undefined): Check =>
  built == null
    ? { state: "building" }
    : "errors" in built
      ? { state: "failed", errors: built.errors }
      : { state: "passed" };

const foldersOf = (built: Built | null | undefined): readonly string[] =>
  built == null || "errors" in built ? [] : built.videos;

/** A video of a page: its folder in the repository, its title, its description and its chapter count
 * (of its aula-bundle.json), and its link. */
interface Video {
  readonly video: string;
  readonly title: string;
  readonly description: string | null | undefined;
  readonly chapters: number;
  readonly link: string;
}

/** A lighter video row for the lists and the pages of builds and deployments. */
interface VideoLink {
  readonly video: string;
  readonly title: string;
  readonly link: string;
}

/** What the site root of a build is (one video, one series or a library), and its series with their
 * videos, in the order of its site. */
interface Published {
  readonly kind: "video" | "series" | "library";
  readonly series: readonly { readonly title: string; readonly videos: readonly Video[] }[];
}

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
  return Promise.all(
    built.videos.map(async (video, at): Promise<Video> => {
      const object = await env.BUNDLES.get(`sites/${built.site}/${video === "" ? "" : `${video}/`}${MANIFEST}`);
      // The check of the site (upload.ts) let in only a manifest with a title, a description and
      // a chapter count.
      const manifest = await object?.json<{
        title: string;
        description: string | null | undefined;
        chapters: number;
      }>();
      if (manifest == null) throw new Error(`the site ${built.site} has no ${MANIFEST} for ${video}`);
      const { title, description, chapters } = manifest;
      return { video, title, description, chapters, link: links[at] ?? "" };
    }),
  );
}

/** The published videos of a repository: the build of its main, by series (its site list). */
async function publishedOf(env: Env, config: Settings, repository: string): Promise<Published> {
  const main = (await refsOf(env, repository))?.find(({ name }) => name === "main")?.commit;
  const built = main == null ? null : await readBuild(env.BUNDLES, repository, main);
  if (built == null || "errors" in built) return { kind: "series", series: [] };
  const videos = await videosOf(env, config, repository, built, null);
  const listed = await env.BUNDLES.list({ prefix: `sites/${built.site}/site-`, delimiter: "/" });
  const key = listed.objects.find((object) => SITE_LIST.test(object.key.slice(`sites/${built.site}/`.length)))?.key;
  const object = key == null ? null : await env.BUNDLES.get(key);
  // The check of the site (upload.ts) let in only a site list with a root and its series.
  const list = await object?.json<{
    right: { root: Published["kind"]; series: { title: string; videos: { id: string }[] }[] };
  }>();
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

/** The path of a repository page. */
const repositoryUrl = (repository: string): string => `/repositories/${repository}`;

/** The path of the page of a branch: each segment encoded, the `/` kept. */
const branchUrl = (repository: string, branch: string): string =>
  `${repositoryUrl(repository)}/branches/${branch
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/")}`;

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
 * current breadcrumb, the signed-in user and the link to sign in when there is none. A reader has
 * no user. */
const page = (
  request: Request,
  level: Level,
  component: string,
  props: Props,
  trail: readonly Crumb[],
  current: string,
): Response => {
  const url = new URL(request.url);
  const signedIn = level === "writer";
  const user = signedIn ? sessionUser(request) : null;
  const bar: TopBarData = {
    name: "aula-cloud",
    home: "/",
    trail,
    user: user == null || user === "" ? null : user,
    signIn: signedIn || user != null ? null : `/login?next=${encodeURIComponent(url.pathname + url.search)}`,
  };
  return inertiaPage(request, component, { level, bar, current, ...props });
};

/** The commit of each branch of a repository (main too), or null when there is no repository. */
async function refsOf(env: Env, repository: string): Promise<{ name: string; commit: string }[] | null | undefined> {
  using repo = await openRepository(env.ARTIFACTS, repository);
  if (repo == null) return null;
  const refs = await branches(repo, (await repo.info()).remote);
  return refs.map(({ ref, oid }) => ({ name: ref.slice(BRANCH.length), commit: oid }));
}

/** The repositories. */
async function repositories(env: Env): Promise<string[]> {
  const names: string[] = [];
  let cursor: string | null | undefined;
  do {
    const listed = await env.ARTIFACTS.list(cursor == null ? { limit: 200 } : { limit: 200, cursor });
    names.push(...listed.repos.map(({ name }) => name));
    cursor = listed.cursor;
  } while (cursor != null);
  return names.toSorted((a, b) => a.localeCompare(b));
}

/** The page of the published videos of each repository: the videos of the build of its main. */
async function videosPage(
  request: Request,
  env: Env,
  config: Settings,
  level: Level,
  errors: Props,
): Promise<Response> {
  const rows = await Promise.all(
    (await repositories(env)).map(async (repository) => {
      const { kind, series } = await publishedOf(env, config, repository);
      return {
        repository,
        series: kind === "library" ? series.length : null,
        videos: series.flatMap((one) => one.videos),
      };
    }),
  );
  return page(request, level, "Videos", { repositories: rows, errors }, [], "Repositories");
}

/** The page of a repository: the published videos of its main, by series. */
async function mainPage(
  request: Request,
  env: Env,
  config: Settings,
  level: Level,
  repository: string,
): Promise<Response> {
  if ((await refsOf(env, repository)) == null) return text(404, `there is no repository ${repository}`);
  const { kind, series } = await publishedOf(env, config, repository);
  return page(request, level, "Repository", { repository, kind, series }, [], repository);
}

/** The page of the branches of a repository (not main): the last commit of each, and its check. */
async function branchesPage(request: Request, env: Env, repository: string): Promise<Response> {
  const refs = await refsOf(env, repository);
  if (refs == null) return text(404, `there is no repository ${repository}`);
  const client = createArtifactsClient({
    transport: createBindingTransport({ namespaces: { [NAMESPACE]: env.ARTIFACTS } }),
  });
  const rows = [];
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
  return page(
    request,
    "writer",
    "Branches",
    { repository, branches: rows.toSorted((a, b) => a.name.localeCompare(b.name)) },
    [{ label: repository, href: repositoryUrl(repository) }],
    "Branches",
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
  refused: string | null | undefined,
): Promise<Response> {
  const refs = await refsOf(env, repository);
  if (refs == null) return text(404, `there is no repository ${repository}`);
  const commit = refs.find(({ name }) => name === branch)?.commit;
  if (commit == null) return text(404, `${repository} has no branch ${branch}`);
  const main = refs.find(({ name }) => name === "main")?.commit;
  const built = await readBuild(env.BUNDLES, repository, commit);
  const published = main == null ? [] : foldersOf(await readBuild(env.BUNDLES, repository, main));
  const mains = videoLinks(config.app, repository, published, null);
  return page(
    request,
    "writer",
    "Branch",
    {
      repository,
      branch,
      commit,
      main,
      check: check(built),
      videos: (await videosOf(env, config, repository, built, commit)).map((video) => ({
        ...video,
        main: mains[published.indexOf(video.video)],
      })),
      refused,
    },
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
  const rows = await builds(env.DB, {
    repository,
    before: before == null || before === "" ? null : before,
  });
  const listed = await Promise.all(
    rows.map(async (build) => {
      const deployment = await deploymentOfBuild(env.DB, build.id);
      return {
        ...build,
        time: relativeTime(build.started_at),
        deployment: deployment == null ? null : deployment.id,
      };
    }),
  );
  return page(
    request,
    level,
    repository == null ? "Builds" : "RepositoryBuilds",
    { repository, builds: listed },
    repository == null ? [] : [{ label: repository, href: repositoryUrl(repository) }],
    "Builds",
  );
}

/** The page of one build: its state, the step that failed and the errors (R2), its video links,
 * and its deployment if it has one. A writer page. */
async function buildPage(request: Request, env: Env, config: Settings, id: string): Promise<Response> {
  const build = await buildOf(env.DB, id);
  if (build == null) return text(404, "not found");
  const built = await readBuild(env.BUNDLES, build.repository, build.commit);
  const errors = built != null && "errors" in built ? built.errors : null;
  const videos = await videosOf(env, config, build.repository, built, build.commit);
  const deployment = await deploymentOfBuild(env.DB, build.id);
  return page(
    request,
    "writer",
    "Build",
    {
      build: {
        ...build,
        time: relativeTime(build.started_at),
        endedTime: build.ended_at == null ? null : relativeTime(build.ended_at),
        errors,
        videos: videos.map(({ video, title, link }): VideoLink => ({ video, title, link })),
        deployment:
          deployment == null
            ? null
            : { id: deployment.id, user: deployment.user, via: deployment.via, at: deployment.at },
      },
    },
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
  const rows = await deployments(env.DB, { repository, before });
  const listed = await Promise.all(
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
  return page(
    request,
    level,
    repository == null ? "Deployments" : "RepositoryDeployments",
    { repository, deployments: listed },
    repository == null ? [] : [{ label: repository, href: repositoryUrl(repository) }],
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
  const built = await readBuild(env.BUNDLES, deployment.repository, deployment.commit);
  const videos = await videosOf(env, config, deployment.repository, built, null);
  return page(
    request,
    level,
    "Deployment",
    {
      deployment: {
        ...deployment,
        time: relativeTime(deployment.at),
        videos: videos.map(({ video, title, link }): VideoLink => ({ video, title, link })),
      },
    },
    [{ label: deployment.repository, href: repositoryUrl(deployment.repository) }],
    shortCommit(deployment.commit),
  );
}

/** A place in the code browser of a repository: a folder, a file, or the commits of a ref. */
interface CodeLocation {
  readonly repo: string;
  readonly ref: string;
  readonly tab: "files" | "commits";
  readonly path?: string | null | undefined;
  readonly file?: string | null | undefined;
  readonly commit?: string | null | undefined;
}

/** Splits the path after tree or blob into a ref and a path of the repository. A branch name can
 * hold `/`: the longest branch of the repository that prefixes the path wins, else the first
 * segment is the ref (a commit hash, for example). */
function splitCodePath(decoded: string, branchNames: readonly string[]): { ref: string; path: string } {
  const names = [...new Set([...branchNames, "main"])]
    .filter((name) => decoded === name || decoded.startsWith(`${name}/`))
    .toSorted((a, b) => b.length - a.length);
  const ref = names[0];
  if (ref != null) return { ref, path: decoded === ref ? "" : decoded.slice(ref.length + 1) };
  const slash = decoded.indexOf("/");
  return slash === -1
    ? { ref: decoded === "" ? "main" : decoded, path: "" }
    : { ref: decoded.slice(0, slash), path: decoded.slice(slash + 1) };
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
  return page(
    request,
    level,
    "Code",
    { repository, location },
    [{ label: repository, href: repositoryUrl(repository) }],
    "Code",
  );
}

/** The body of an action: a JSON object of the web app. */
async function field(request: Request, name: string): Promise<string> {
  const value: unknown = Reflect.get(Object(await request.json()), name);
  return typeof value === "string" ? value : "";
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
  if (pathname === "/callback") return callback(request, url, config);
  if (pathname === "/signed-out") return signedOut(config);
  if (pathname.startsWith(`${API}/`)) {
    // A reader gets the answer of no route, not 403, so branch names do not leak.
    if ((await levelOf(request, config)) === "reader") return text(404, "not found");
    return artifactsHandler(env, config)(request);
  }
  const buildRoute = /^\/builds(?:\/([^/]+))?$/.exec(pathname);
  const deploymentRoute = /^\/deployments(?:\/([^/]+))?$/.exec(pathname);
  const repositoryRoute =
    /^\/repositories(?:\/([^/]+)(?:\/(branches|tree|blob|builds|deployments)(?:\/(.+))?)?)?$/.exec(pathname);
  const app =
    pathname === "/" ||
    pathname === "/logout" ||
    pathname === "/repositories" ||
    pathname.startsWith("/repositories/") ||
    pathname.startsWith("/builds") ||
    pathname.startsWith("/deployments");
  if (!app) return null;
  const level = await levelOf(request, config);
  if (level == null) return away(request, `/login?next=${encodeURIComponent(pathname)}`);
  const method = request.method;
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
      if (repositoryRoute?.[2] == null) return mainPage(request, env, config, level, repository);
      if (repositoryRoute[2] === "deployments" && repositoryRoute?.[3] == null) {
        return deploymentsPage(request, url, env, config, level, repository);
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
      const name = await field(request, "name");
      if (!validRepository(name)) return videosPage(request, env, config, level, { name: REPOSITORY_RULE });
      using repo = await makeRepository(env.ARTIFACTS, name);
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
  if (section == null) {
    if (method === "GET") return mainPage(request, env, config, level, repository);
    if (method === "DELETE") {
      await env.ARTIFACTS.delete(repository);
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
      if (repo != null) await deleteBranch(repo, name, commit);
    }
    return redirect(`${repositoryUrl(repository)}/branches`);
  }
  if (method === "POST") {
    // Publish: the commit that the page showed. Only Publish moves main (the MCP tool publish).
    const commit = await field(request, "commit");
    if (!/^[0-9a-f]{40}$/.test(commit)) return text(400, "Publish needs the whole commit id");
    const result = await env.BUILDER.getByName(`publish:${repository}`).publish(
      repository,
      commit,
      sessionUser(request),
      "web",
    );
    if ("refused" in result)
      return branchPage(request, env, config, repository, name, `publish refused: ${result.refused}`);
    return redirect(repositoryUrl(repository));
  }
  return text(405, "not an action of the web app");
}
