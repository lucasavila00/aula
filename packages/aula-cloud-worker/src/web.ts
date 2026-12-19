// The web app of the app's origin: a person sees the published videos of every repository (one
// for each root), main and the branches of each, what a branch changes, in the code and in the player, and publishes it.
// The agent writes every change; the web app writes no video.
//
// Each page is a route here that reads its data and answers an Inertia page (inertia.ts): the
// React component of web/pages.tsx and its props. Each action (create, delete, Publish) is a
// route that does the work and redirects. The git views are Cloudflare's: the handler of
// @cloudflare/artifacts at /api/artifacts/ serves the reads of the Kumo block and of its hooks,
// and only to a person who signed in (session.ts). Nothing writes through it.

import { createArtifactsClient } from "@cloudflare/artifacts";
import { type AuthorizeRule, createArtifactsHandler, createBindingTransport } from "@cloudflare/artifacts/server";

import { type Built, readBuild, videoLinks } from "./build.ts";
import { decodePath, type Env, type Settings, text } from "./env.ts";
import { away, page, type Props, redirect } from "./inertia.ts";
import { branches, deleteBranch, makeRepository, repository, ROOT_RULE, validRoot } from "./repos.ts";
import { callback, hasSession, login } from "./session.ts";
import { MANIFEST } from "./upload.ts";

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
    (await hasSession(request, config)) ? true : { allowed: false, status: 401, message: "sign in again" };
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

/** A video of a page: its folder in the root ("" for a root of one video), its title and its
 * description, and its link. */
interface Video {
  readonly video: string;
  readonly title: string;
  readonly description: string | null | undefined;
  readonly link: string;
}

/** The videos of the build of a commit of a root, with the title and the description of the
 * aula-bundle.json of each, and their links: of the commit, or of main (published) when `commit`
 * is null. */
async function videosOf(
  env: Env,
  config: Settings,
  root: string,
  built: Built | null | undefined,
  commit: string | null | undefined,
): Promise<Video[]> {
  if (built == null || "errors" in built) return [];
  const links = videoLinks(config.app, root, built.videos, commit);
  return Promise.all(
    built.videos.map(async (video, at): Promise<Video> => {
      const object = await env.BUNDLES.get(`sites/${built.site}/${video === "" ? "" : `${video}/`}${MANIFEST}`);
      // The check of the site (upload.ts) let in only a manifest with a title and a description.
      const manifest = await object?.json<{ title: string; description: string | null | undefined }>();
      if (manifest == null) throw new Error(`the site ${built.site} has no ${MANIFEST} for ${video}`);
      return { video, title: manifest.title, description: manifest.description, link: links[at] ?? "" };
    }),
  );
}

/** The commit of each branch of a root (main too), or null when there is no root. */
async function refsOf(env: Env, root: string): Promise<{ name: string; commit: string }[] | null | undefined> {
  using repo = await repository(env.ARTIFACTS, root);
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
async function videosPage(request: Request, env: Env, config: Settings, errors: Props): Promise<Response> {
  const rows = await Promise.all(
    (await repositories(env)).map(async (root) => {
      const main = (await refsOf(env, root))?.find(({ name }) => name === "main")?.commit;
      const built = main == null ? null : await readBuild(env.BUNDLES, root, main);
      return { root, videos: await videosOf(env, config, root, built, null) };
    }),
  );
  return page(request, "Videos", { repositories: rows, errors });
}

/** The page of main of a root: its files and history (the Kumo block), and its videos. */
async function mainPage(request: Request, env: Env, config: Settings, root: string): Promise<Response> {
  const refs = await refsOf(env, root);
  if (refs == null) return text(404, `there is no repository ${root}`);
  const main = refs.find(({ name }) => name === "main")?.commit;
  const built = main == null ? null : await readBuild(env.BUNDLES, root, main);
  return page(request, "Repository", {
    root,
    main,
    check: main == null ? null : check(built),
    videos: await videosOf(env, config, root, built, null),
  });
}

/** The page of the branches of a root (not main): the last commit of each, and its check. */
async function branchesPage(request: Request, env: Env, root: string): Promise<Response> {
  const refs = await refsOf(env, root);
  if (refs == null) return text(404, `there is no repository ${root}`);
  const client = createArtifactsClient({
    transport: createBindingTransport({ namespaces: { [NAMESPACE]: env.ARTIFACTS } }),
  });
  const rows = [];
  for (const { name, commit } of refs.filter((ref) => ref.name !== "main")) {
    const { author, authoredAt, message } = await client.getCommit(NAMESPACE, root, commit);
    rows.push({
      name,
      commit,
      message: message.split("\n")[0] ?? "",
      author: author.name,
      time: authoredAt,
      check: check(await readBuild(env.BUNDLES, root, commit)),
    });
  }
  return page(request, "Branches", { root, branches: rows.toSorted((a, b) => a.name.localeCompare(b.name)) });
}

/** The page of a branch: its diff against main (the hooks of the Artifacts SDK), its check, and
 * its videos beside those of main. `refused` is why Publish refused. */
async function branchPage(
  request: Request,
  env: Env,
  config: Settings,
  root: string,
  branch: string,
  refused: string | null | undefined,
): Promise<Response> {
  const refs = await refsOf(env, root);
  if (refs == null) return text(404, `there is no repository ${root}`);
  const commit = refs.find(({ name }) => name === branch)?.commit;
  if (commit == null) return text(404, `${root} has no branch ${branch}`);
  const main = refs.find(({ name }) => name === "main")?.commit;
  const built = await readBuild(env.BUNDLES, root, commit);
  const published = main == null ? [] : foldersOf(await readBuild(env.BUNDLES, root, main));
  const mains = videoLinks(config.app, root, published, null);
  return page(request, "Branch", {
    root,
    branch,
    commit,
    main,
    check: check(built),
    videos: (await videosOf(env, config, root, built, commit)).map((video) => ({
      ...video,
      main: mains[published.indexOf(video.video)],
    })),
    refused,
  });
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
  if (pathname.startsWith(`${API}/`)) return artifactsHandler(env, config)(request);
  const route = /^\/(?:repositories(?:\/([^/]+)(\/branches(?:\/(.+))?)?)?)?$/.exec(pathname);
  if (route == null) return null;
  if (!(await hasSession(request, config))) return away(request, `/login?next=${encodeURIComponent(pathname)}`);
  const method = request.method;
  // An action comes from a page of the app: a cookie of another site's request does nothing.
  if (method !== "GET" && method !== "HEAD" && request.headers.get("Origin") !== config.app.origin) {
    return text(403, "an action of the web app comes from its own pages");
  }
  const [, root, rest, branch] = route;
  if (root == null) {
    if (method === "GET" && pathname === "/") return videosPage(request, env, config, {});
    if (method === "POST" && pathname === "/repositories") {
      const name = await field(request, "name");
      if (!validRoot(name)) return videosPage(request, env, config, { name: ROOT_RULE });
      using repo = await makeRepository(env.ARTIFACTS, name);
      return redirect(`/repositories/${name}`);
    }
    return text(405, "not an action of the web app");
  }
  if (!validRoot(root)) return text(404, ROOT_RULE);
  if (rest == null) {
    if (method === "GET") return mainPage(request, env, config, root);
    if (method === "DELETE") {
      await env.ARTIFACTS.delete(root);
      return redirect("/");
    }
    return text(405, "not an action of the web app");
  }
  if (branch == null)
    return method === "GET" ? branchesPage(request, env, root) : text(405, "not an action of the web app");
  const name = decodePath(branch);
  if (name == null) return text(404, "not a branch");
  if (name === "main") return redirect(`/repositories/${root}`);
  if (method === "GET") return branchPage(request, env, config, root, name, null);
  if (method === "DELETE") {
    const commit = (await refsOf(env, root))?.find((one) => one.name === name)?.commit;
    if (commit != null) {
      using repo = await repository(env.ARTIFACTS, root);
      if (repo != null) await deleteBranch(repo, name, commit);
    }
    return redirect(`/repositories/${root}/branches`);
  }
  if (method === "POST") {
    // Publish: the commit that the page showed. Only Publish moves main (the MCP tool publish).
    const commit = await field(request, "commit");
    if (!/^[0-9a-f]{40}$/.test(commit)) return text(400, "Publish needs the whole commit id");
    const result = await env.BUILDER.getByName(`publish:${root}`).publish(root, commit);
    if ("refused" in result) return branchPage(request, env, config, root, name, `publish refused: ${result.refused}`);
    return redirect(`/repositories/${root}`);
  }
  return text(405, "not an action of the web app");
}
