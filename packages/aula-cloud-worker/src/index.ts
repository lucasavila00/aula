// The Worker of aula-cloud: @beff/aula-cloud exports it, and an install (example/ of that package)
// deploys it with `npx wrangler deploy`. See the README of @beff/aula-cloud.
//
// The Worker has two origins. The app (APP_URL) serves the web app (web.ts), the MCP server
// (`/mcp`) and its OAuth server (oauth.ts), the upload URL, the git URLs of the repositories (`/git/<repository>.git`), the links of
// the uploads (`/v/<id>/`) and of the builds of the repositories (`/r/<repository>/@<commit>/<video>/`,
// `/r/<repository>/<video>/` for main), and the hosted files of R2 (`/<sha256>/<name>`:
// a repository whose aula.json has the app as its `cloud` downloads them from here). The media origin (MEDIA_URL) serves each site
// at `/s/<id>/`: the files of `aula site` from R2, and the files of the player of its aula version
// (`assets/`, `isolation.js`) from `players/<aula>/` in R2. It adds `<meta name="aula-host"
// content="/s/<id>/aula-host.json">` to each HTML page, and answers that URL with the description
// of the top bar of the site (host-bar.ts): the name of the app, the breadcrumbs and the signed-in
// user. The page that runs the code of a bundle is on the media origin, so that code cannot act
// as the app.

import { createMcpHandler } from "agents/mcp/server";

import { decodePath, type Env, type Settings, settings, text } from "./env.ts";
import { guard } from "./guard.ts";
import { away } from "./inertia.ts";
import { readBuild, readHosted } from "./build.ts";
import { HOST_BAR_FILE, hostBar, hostBarPath } from "./host-bar.ts";
import { authorizeMedia, mediaUrl } from "./media-auth.ts";
import { mcpServer } from "./mcp.ts";
import { authorize, grantUser, oauthServer } from "./oauth.ts";
import { contentType } from "./mime.ts";
import { mainOf } from "./repos.ts";
import { levelOf, sessionUser } from "./session.ts";
import { fileBody, readSite, siteFile } from "./site.ts";
import { web } from "./web.ts";
import { PLAYER_FILES, receive } from "./upload.ts";

// The Durable Object of the builds, its Workflow, and the entrypoints of the Container's requests
// (build.ts).
export { Build, Builder, Hosted, Registry, Source } from "./build.ts";

// The headers of a cross-origin isolated page (isolation-headers of aula's engine).
const ISOLATION = [
  ["Cross-Origin-Opener-Policy", "same-origin"],
  ["Cross-Origin-Embedder-Policy", "require-corp"],
  ["Cross-Origin-Resource-Policy", "same-origin"],
] as const;

/** The MCP server: the OAuth server (oauth.ts) lets in only a call with a token of the app, and
 * gives the props of its grant, with the user, in ctx.props. */
const mcp: ExportedHandlerFetchHandler<Env> = (request, env, ctx) =>
  createMcpHandler(() => mcpServer(env, settings(env), grantUser(ctx.props)), { route: "/mcp" })(request, env, ctx);

/** Each request but the OAuth server's own and /mcp. */
const app: ExportedHandlerFetchHandler<Env> = async (request, env) => {
  const config = settings(env);
  const url = new URL(request.url);
  if (url.host === config.media.host) return media(request, url, env, config);
  if (url.pathname === "/authorize") return authorize(request, env, config);
  if (/^\/[0-9a-f]{64}\/[^/]+$/.test(url.pathname)) return hostedFile(request, env, url.pathname);
  const repository = /^\/git\/([^/]+)\.git(\/.*)$/.exec(url.pathname);
  if (repository?.[1] != null && repository[2] != null) return guard(request, env, repository[1], repository[2]);
  const upload = /^\/upload\/([^/]+)$/.exec(url.pathname)?.[1];
  if (upload != null) {
    if (request.method !== "POST") return text(405, "send the folder of aula site with POST");
    return receive(request, env, config, upload);
  }
  const built = /^\/r\/([^/]+)\/(?:@([0-9a-f]{40})\/)?(.*)$/.exec(url.pathname);
  if (built?.[1] != null) {
    const access = await linkAccess(request, url, config);
    if ("denied" in access) return access.denied;
    return builtLink(env, config, built[1], built[2], built[3] ?? "", access.user);
  }
  const link = /^\/v\/([a-z2-7]+)\/$/.exec(url.pathname)?.[1];
  if (link != null) {
    const access = await linkAccess(request, url, config);
    if ("denied" in access) return access.denied;
    const site = await readSite(env.BUNDLES, link);
    if (site == null) return text(404, "no video at this link");
    return Response.redirect(await mediaUrl(config, link, site.open, access.user), 302);
  }
  // The web app: its pages are isolated too, so that the players in their frames are.
  const page = await web(request, url, env, config);
  if (page != null) return isolated(page);
  return isolated(await env.ASSETS.fetch(request));
};

export default {
  fetch: (request, env, ctx) => oauthServer(settings(env), { mcp, app }).fetch(request, env, ctx),
} satisfies ExportedHandler<Env>;

/** The user of the session of a link, or the redirect to sign in when the link needs a session
 * and the request has none: on a private install, with no session, levelOf gives null. On a public
 * install a reader has no user; a writer has the session's user. */
async function linkAccess(
  request: Request,
  url: URL,
  config: Settings,
): Promise<{ readonly user: string | null | undefined } | { readonly denied: Response }> {
  const level = await levelOf(request, config);
  if (level == null) return { denied: away(request, `/login?next=${encodeURIComponent(url.pathname)}`) };
  return { user: level === "writer" ? sessionUser(request) : null };
}

/** The page of the published videos of a repository. */
const repositoryPage = (repository: string): Response =>
  new Response(null, { status: 302, headers: { Location: `/repositories/${encodeURIComponent(repository)}` } });

/** The link of a video of a repository: /r/<repository>/@<commit>/<video>/ plays the build of a
 * commit, /r/<repository>/<video>/ the build of main (the published video). It sends the viewer
 * to the site of the build on the media origin, or to the page of the published videos when main
 * has no video at the root (a series or a library). */
async function builtLink(
  env: Env,
  config: Settings,
  repository: string,
  commit: string | null | undefined,
  path: string,
  user: string | null | undefined,
): Promise<Response> {
  const video = path.replace(/\/$/, "");
  if (path !== "" && !path.endsWith("/")) return text(404, "no video at this link");
  const at = commit ?? (await mainOf(env.ARTIFACTS, repository));
  if (at == null) return text(404, `${repository} has no published video`);
  const build = await readBuild(env.BUNDLES, repository, at);
  if (build == null) return text(404, `${at} has no build yet`);
  if ("errors" in build || !build.videos.includes(video)) {
    if (commit == null && path === "") return repositoryPage(repository);
    return text(404, "no video at this link");
  }
  return Response.redirect(await mediaUrl(config, build.site, `${video}/`, user), 302);
}

/** The media origin: /s/<id>/<path>, the files of an upload, and the player of its aula version. */
async function media(request: Request, url: URL, env: Env, config: Settings): Promise<Response> {
  const match = /^\/s\/([a-z2-7]+)\/(.*)$/.exec(url.pathname);
  const id = match?.[1];
  if (id == null) return text(404, "not found");
  const access = await authorizeMedia(request, url, config, id);
  if ("denied" in access) return access.denied;
  const { user, setCookie } = access;
  const open = config.visibility === "public";
  const site = await readSite(env.BUNDLES, id);
  if (site == null) return text(404, "no video at this link");
  const { aula } = site;
  let path = decodePath(match?.[2] ?? "");
  if (path == null) return text(404, "not found");
  if (path === HOST_BAR_FILE) {
    const bar = await hostBar(env, config, id, user);
    const response = Response.json(bar, {
      headers: {
        "Cache-Control": "no-store",
        "Cross-Origin-Resource-Policy": "same-origin",
      },
    });
    if (setCookie != null) response.headers.append("Set-Cookie", setCookie);
    return response;
  }
  if (path === "" || path.endsWith("/")) path += "index.html";
  if (PLAYER_FILES.test(path)) {
    // The player of a site is in R2 only (players/<aula>/<path>): this route never gets one from
    // npm. `player()` (upload.ts, build.ts) stored it before the link existed.
    const object = await env.BUNDLES.get(`players/${aula}/${path}`);
    if (object == null) return text(404, "not found");
    const headers = new Headers();
    headers.set("Content-Type", contentType(path));
    headers.set("ETag", object.httpEtag);
    // A player version never changes. A private install keeps it out of shared caches.
    headers.set("Cache-Control", `${open ? "public" : "private"}, max-age=31536000, immutable`);
    for (const [name, value] of ISOLATION) headers.set(name, value);
    if (setCookie != null) headers.append("Set-Cookie", setCookie);
    return new Response(request.method === "HEAD" ? null : object.body, { headers });
  }
  if (siteFile(site, path) == null) return text(404, "not found");
  const etag = JSON.stringify(`${id}:${path}`);
  const headers = new Headers();
  headers.set("ETag", etag);
  // A link never changes what it plays.
  headers.set("Cache-Control", `${open ? "public" : "private"}, max-age=31536000, immutable`);
  for (const [name, value] of ISOLATION) headers.set(name, value);
  // The page of a video plays in a frame of the web app, on the app's origin.
  if (path.endsWith(".html")) headers.set("Cross-Origin-Resource-Policy", "cross-origin");
  if (setCookie != null) headers.append("Set-Cookie", setCookie);
  if (etagMatches(request.headers.get("If-None-Match"), etag)) {
    return new Response(null, { status: 304, headers });
  }
  const fetched = await fileBody(env.BUNDLES, site, path, request.headers.get("Range"));
  if (fetched == null) return text(404, "not found");
  for (const [name, value] of fetched.headers) headers.set(name, value);
  if (request.method === "HEAD") {
    await fetched.body?.cancel();
    return new Response(null, { status: fetched.status, headers });
  }
  const base = new Response(fetched.body, { status: fetched.status, headers });
  const response = path.endsWith(".html") && fetched.status === 200 ? markHostBar(base, id) : base;
  return response;
}

/** Whether an If-None-Match header names the ETag `etag`: the tag, a weak tag, or `*`. */
function etagMatches(header: string | null | undefined, etag: string): boolean {
  if (header == null) return false;
  return header.split(",").some((one) => {
    const tag = one.trim();
    return tag === "*" || tag === etag || tag === `W/${etag}`;
  });
}

/** Adds the `aula-host` meta element to the `<head>` of an HTML page of a site. The mark names
 * the URL of the description of the top bar of the site; it is the same for each request of the
 * site, so the page stays immutable in the cache. */
function markHostBar(page: Response, site: string): Response {
  const meta = `<meta name="aula-host" content="${hostBarPath(site)}">`;
  const rewritten = new HTMLRewriter()
    .on("head", {
      element(element) {
        element.append(meta, { html: true });
      },
    })
    .transform(page);
  rewritten.headers.delete("Content-Length");
  return new Response(rewritten.body, {
    status: rewritten.status,
    statusText: rewritten.statusText,
    headers: rewritten.headers,
  });
}

/** A hosted file of R2 (`readHosted`), for anyone: the CLI of a root whose `cloud` is the app, and
 * the players of its pages on other origins (CORS). 404 when R2 does not have it. */
async function hostedFile(request: Request, env: Env, path: string): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return text(405, "get a hosted file with GET");
  const object = (await readHosted(env, path))?.object;
  if (object == null) return text(404, "this app does not have this hosted file");
  const headers = new Headers({
    ETag: object.httpEtag,
    // A hosted file is named by its SHA-256: it never changes.
    "Cache-Control": "public, max-age=31536000, immutable",
    "Access-Control-Allow-Origin": "*",
    "Cross-Origin-Resource-Policy": "cross-origin",
  });
  return new Response(request.method === "HEAD" ? null : object.body, { headers });
}

function isolated(asset: Response): Response {
  const response = new Response(asset.body, asset);
  for (const [name, value] of ISOLATION) response.headers.set(name, value);
  return response;
}
