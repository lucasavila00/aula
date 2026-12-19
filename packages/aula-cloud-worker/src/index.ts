// The Worker of aula-cloud: @beff/aula-cloud exports it, and an install (example/ of that package)
// deploys it with `npx aula-cloud wrangler` and `npx wrangler deploy`. See the README of @beff/aula-cloud.
//
// The Worker has two origins. The app (APP_URL) serves the web app (web.ts), the MCP server
// (`/mcp`) and its OAuth server (oauth.ts), the git URLs of the repositories (`/git/<repository>.git`),
// the links of the builds of the repositories (`/r/<repository>/@<commit>/<video>/`,
// `/r/<repository>/<video>/` for main), and the hosted files of R2 (`/<sha256>/<name>`:
// a repository whose aula.json has the app as its `cloud` downloads them from here). The media origin (MEDIA_URL) serves each site
// at `/s/<id>/`: the files of `aula site` from R2, and the files of the player of its aula version
// (`assets/`, `isolation.js`) from `players/<aula>/` in R2. It adds `<meta name="aula-host"
// content="/s/<id>/aula-host.json">` to each HTML page, and answers that URL with the description
// of the top bar of the site (host-bar.ts): the name of the app, the breadcrumbs and the signed-in
// user. A site whose build made the cues of `cloud/voice` (narration.ts) gets `<meta
// name="aula-voice" content="cloud/voice">` too, its `SiteVoice` at `/s/<id>/aula-cloud-voice.json`
// and each finished cue at `/s/<id>/aula-cue/<hash>`, from R2. The page that runs the code of a bundle is on the media origin, so that code cannot act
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
import { mainOf } from "./cache.ts";
import { archivedRepository } from "./records.ts";
import { levelOf, sessionUser } from "./session.ts";
import { CLOUD_VOICE_FILE, CUE_FOLDER, fileBody, readSite, siteFile } from "./site.ts";
import { CUE_HASH, cueKey } from "./narration.ts";
import { web } from "./web.ts";
import { PLAYER_FILES } from "./upload.ts";

// The Durable Object of the builds, its Workflow, and the entrypoints of the Container's requests
// (build.ts).
export { Build, Builder, Hosted, Registry, Source } from "./build.ts";
// The narration of `cloud/voice` in the Container, and the `AI` binding of `aula-cloud wrangler
// --dev` (narration.ts).
export { DevAI, Narration } from "./narration.ts";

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
  const built = /^\/r\/([^/]+)\/(?:@([0-9a-f]{40})\/)?(.*)$/.exec(url.pathname);
  if (built?.[1] != null) {
    if ((await archivedRepository(env.DB, built[1])) != null) {
      return text(404, `the repository ${built[1]} is archived`);
    }
    const access = await linkAccess(request, url, config);
    if ("denied" in access) return access.denied;
    return builtLink(env, config, built[1], built[2], built[3] ?? "", access.user);
  }
  // The web app: its pages are isolated too, so that the players in their frames are.
  const page = await web(request, url, env, config);
  if (page != null) return isolated(page);
  return isolated(await env.ASSETS.fetch(request));
};

export default {
  fetch: (request, env, ctx) => oauthServer(settings(env), { mcp, app }).fetch(request, env, ctx),
} satisfies ExportedHandler<Env>;

/** The user of the session of a link, or the redirect to sign in when the request has no
 * session. */
async function linkAccess(
  request: Request,
  url: URL,
  config: Settings,
): Promise<{ readonly user: string } | { readonly denied: Response }> {
  if ((await levelOf(request, config)) == null) {
    return { denied: away(request, `/login?next=${encodeURIComponent(url.pathname)}`) };
  }
  return { user: sessionUser(request) };
}

/** The page of the published videos of a repository. */
const repositoryPage = (repository: string): Response =>
  new Response(null, { status: 302, headers: { Location: `/projects/${encodeURIComponent(repository)}` } });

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
  const at = commit ?? (await mainOf(env, repository));
  if (at == null) return text(404, `${repository} has no published video`);
  const build = await readBuild(env.BUNDLES, repository, at);
  if (build == null) return text(404, `${at} has no build yet`);
  if ("errors" in build || !build.videos.includes(video)) {
    if (commit == null && path === "") return repositoryPage(repository);
    return text(404, "no video at this link");
  }
  return Response.redirect(await mediaUrl(config, build.site, `${video}/`, user), 302);
}

/** The media origin: /s/<id>/<path>, the files of a site, and the player of its aula version. */
async function media(request: Request, url: URL, env: Env, config: Settings): Promise<Response> {
  const match = /^\/s\/([a-z2-7]+)\/(.*)$/.exec(url.pathname);
  const id = match?.[1];
  if (id == null) return text(404, "not found");
  const access = await authorizeMedia(request, url, config, id);
  if ("denied" in access) return access.denied;
  const { user, setCookie } = access;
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
  if (path === CLOUD_VOICE_FILE) {
    if (site.cloud == null) return text(404, "this build made no cue of cloud/voice");
    const response = Response.json(site.cloud, {
      headers: { "Cache-Control": "private, max-age=31536000, immutable", "Cross-Origin-Resource-Policy": "same-origin" },
    });
    if (setCookie != null) response.headers.append("Set-Cookie", setCookie);
    return response;
  }
  if (path.startsWith(`${CUE_FOLDER}/`)) {
    const hash = path.slice(CUE_FOLDER.length + 1);
    // The build made each cue that its player asks for: a cue that R2 does not have is a defect.
    const object = CUE_HASH.test(hash) ? await env.BUNDLES.get(cueKey(hash)) : null;
    if (object == null) return text(404, "aula-cloud has no such cue of cloud/voice");
    const headers = new Headers({
      "Content-Type": "application/octet-stream",
      ETag: object.httpEtag,
      // A cue is named by the hash of its key: it never changes.
      "Cache-Control": "private, max-age=31536000, immutable",
      "Cross-Origin-Resource-Policy": "same-origin",
    });
    if (setCookie != null) headers.append("Set-Cookie", setCookie);
    return new Response(request.method === "HEAD" ? null : object.body, { headers });
  }
  if (path === "" || path.endsWith("/")) path += "index.html";
  if (PLAYER_FILES.test(path)) {
    // The player of a site is in R2 only (players/<aula>/<path>): this route never gets one from
    // npm. `player()` (players.ts, build.ts) stored it before the link existed.
    const object = await env.BUNDLES.get(`players/${aula}/${path}`);
    if (object == null) return text(404, "not found");
    const headers = new Headers();
    headers.set("Content-Type", contentType(path));
    headers.set("ETag", object.httpEtag);
    // A player version never changes. An install is private: keep it out of shared caches.
    headers.set("Cache-Control", "private, max-age=31536000, immutable");
    for (const [name, value] of ISOLATION) headers.set(name, value);
    if (setCookie != null) headers.append("Set-Cookie", setCookie);
    return new Response(request.method === "HEAD" ? null : object.body, { headers });
  }
  if (siteFile(site, path) == null) return text(404, "not found");
  const etag = JSON.stringify(`${id}:${path}`);
  const headers = new Headers();
  headers.set("ETag", etag);
  // A link never changes what it plays. An install is private: keep it out of shared caches.
  headers.set("Cache-Control", "private, max-age=31536000, immutable");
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
  const response =
    path.endsWith(".html") && fetched.status === 200 ? markHostBar(base, id, site.cloud != null) : base;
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
 * site, so the page stays immutable in the cache. A site with the cues of `cloud/voice` (`cloud`)
 * gets the `aula-voice` meta element too: the player adds the voice to its menu. */
function markHostBar(page: Response, site: string, cloud: boolean): Response {
  const voice = cloud ? `<meta name="aula-voice" content="cloud/voice">` : "";
  const meta = `<meta name="aula-host" content="${hostBarPath(site)}">${voice}`;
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
