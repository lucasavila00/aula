// The Worker of aula-cloud: @beff/aula-cloud exports it, and an install (example/ of that package)
// deploys it with `npx aula-cloud wrangler` and `npx wrangler deploy`. See the README of @beff/aula-cloud.
//
// The Worker has two origins. The app (APP_URL) serves the web app (web.ts), the MCP server
// (`/mcp`) and its OAuth server (oauth.ts), the git URLs of the repositories (`/git/<repository>.git`),
// the links of the builds of the repositories (`/r/<repository>/@<commit>/<video>/`,
// `/r/<repository>/<video>/` for main: pages of the app that frame the video), and the hosted
// files of R2 (`/<sha256>/<name>`: a repository whose aula.json has the app as its `cloud`
// downloads them from here). The media origin (MEDIA_URL) serves each site at `/s/<id>/`: the
// files of `aula site` from R2, and the files of the player of its aula version (`assets/`,
// `isolation.js`) from `players/<aula>/` in R2. The card of show (show.ts) reads the same files
// at `/card/<token>/s/<id>/` (the token of the tool watch, media-auth.ts) and the player files at
// `/public/player/<aula>/`, with CORS `*` and no cookie.
// A site whose build made the cues of `cloud/voice` (narration.ts) gets `<meta name="aula-voice"
// content="cloud/voice">` in each HTML page, its `CloudVoiceJson` at `/s/<id>/aula-cloud-voice.json` and
// each finished cue at `/s/<id>/aula-cue/<hash>`, from R2. The page that runs the code of a bundle
// is on the media origin, so that code cannot act as the app.

import { createMcpHandler } from "agents/mcp/server";

import { decodePath, type Env, type Settings, settings, text } from "./env.ts";
import { guard } from "./guard.ts";
import { readHosted } from "./build.ts";
import { authorizeMedia, mediaRedirect, validCardToken } from "./media-auth.ts";
import { mcpServer } from "./mcp.ts";
import { authorize, grantName, grantUser, oauthServer } from "./oauth.ts";
import { limitMcpRequest } from "./rate.ts";
import { contentType } from "./mime.ts";
import { CLOUD_VOICE_FILE, CUE_FOLDER, fileBody, readSite, siteFile } from "./site.ts";
import { CUE_HASH, cueKey } from "./narration.ts";
import { web } from "./web.ts";
import { PLAYER_FILES } from "./upload.ts";

// The Durable Object of the builds, its Workflow, and the entrypoints of the Container's requests
// (build.ts). The gate of `buildsAtOnce` (gate.ts).
export { Build, Builder, Hosted, Registry, Source } from "./build.ts";
export { BuildGate } from "./gate.ts";
// The narration of `cloud/voice` in the Container, and the `AI` binding of `aula-cloud wrangler
// --dev` (narration-worker.ts, narration.ts).
export { DevAI, Narration } from "./narration-worker.ts";

// The headers of a cross-origin isolated page (isolation-headers of aula's engine).
const ISOLATION = [
  ["Cross-Origin-Opener-Policy", "same-origin"],
  ["Cross-Origin-Embedder-Policy", "require-corp"],
  ["Cross-Origin-Resource-Policy", "same-origin"],
] as const;

/** The MCP server: the OAuth server (oauth.ts) lets in only a call with a token of the app, and
 * gives the props of its grant, with the user, in ctx.props. A tool call over a limit of the
 * install gets HTTP 429 before the MCP server handles it (rate.ts). */
const mcp: ExportedHandlerFetchHandler<Env> = async (request, env, ctx) => {
  const config = settings(env);
  const user = grantUser(ctx.props);
  const limited = await limitMcpRequest(env, config.limits, user, request, Date.now());
  if (limited != null) return limited;
  return createMcpHandler(() => mcpServer(env, config, user, grantName(ctx.props)), { route: "/mcp" })(
    request,
    env,
    ctx,
  );
};

/** Each request but the OAuth server's own and /mcp. */
const app: ExportedHandlerFetchHandler<Env> = async (request, env) => {
  const config = settings(env);
  const url = new URL(request.url);
  if (url.host === config.media.host) return media(request, url, env, config);
  if (url.pathname === "/authorize") return authorize(request, env, config);
  if (/^\/[0-9a-f]{64}\/[^/]+$/.test(url.pathname)) return hostedFile(request, env, url.pathname);
  const repository = /^\/git\/([^/]+)\.git(\/.*)$/.exec(url.pathname);
  if (repository?.[1] != null && repository[2] != null) return guard(request, env, repository[1], repository[2]);
  // The web app: its pages are isolated too, so that the players in their frames are.
  const page = await web(request, url, env, config);
  if (page != null) return isolated(page);
  return isolated(await env.ASSETS.fetch(request));
};

export default {
  fetch: (request, env, ctx) => oauthServer(settings(env), { mcp, app }).fetch(request, env, ctx),
} satisfies ExportedHandler<Env>;

/** The headers of a file of the card URL (`/card/<token>/s/<id>/`) and of the player
 * (`/public/player/<aula>/`): the nested frame of the card has an opaque origin and sends no cookie, and the
 * token in the path (or none, for the player) is the access. */
const OPEN = [
  ["Access-Control-Allow-Origin", "*"],
  ["Cross-Origin-Resource-Policy", "cross-origin"],
] as const;

/** The media origin: /s/<id>/<path> with the grant or cookie of a site, /card/<token>/s/<id>/<path>
 * with the token of a card URL, and /public/player/<aula>/<path>, the player files of an aula version. */
async function media(request: Request, url: URL, env: Env, config: Settings): Promise<Response> {
  const player = /^\/public\/player\/([\w.+-]+)\/(.*)$/.exec(url.pathname);
  if (player?.[1] != null) return playerFile(request, env, player[1], player[2] ?? "");
  const card = /^\/card\/([^/]+)\/s\/([a-z2-7]+)\/(.*)$/.exec(url.pathname);
  if (card?.[1] != null && card[2] != null) {
    if (!(await validCardToken(card[1], config, card[2])))
      return text(403, "this card link is not valid or has expired");
    return siteResponse(request, env, card[2], card[3] ?? "", null, OPEN);
  }
  const match = /^\/s\/([a-z2-7]+)\/(.*)$/.exec(url.pathname);
  const id = match?.[1];
  if (id == null) return text(404, "not found");
  const access = await authorizeMedia(env.OAUTH_KV, request, url, config, id);
  if ("denied" in access) return access.denied;
  const { setCookie, redirect } = access;
  if (redirect != null) return mediaRedirect(redirect, setCookie);
  return siteResponse(request, env, id, match?.[2] ?? "", setCookie, []);
}

/** A player file (`PLAYER_FILES`) of aula `aula`, from `players/<aula>/` in R2, for anyone: the
 * bytes of the public npm package. */
async function playerFile(request: Request, env: Env, aula: string, raw: string): Promise<Response> {
  const path = decodePath(raw);
  if (path == null || !PLAYER_FILES.test(path)) return text(404, "not found");
  const object = await env.BUNDLES.get(`players/${aula}/${path}`);
  if (object == null) return text(404, "not found");
  const headers = new Headers({
    "Content-Type": contentType(path),
    ETag: object.httpEtag,
    // A player version never changes.
    "Cache-Control": "public, max-age=31536000, immutable",
  });
  for (const [name, value] of ISOLATION) headers.set(name, value);
  for (const [name, value] of OPEN) headers.set(name, value);
  return new Response(request.method === "HEAD" ? null : object.body, { headers });
}

/** A file of the site `id` after its access check: a file of `aula site`, the player of its aula
 * version, its `aula-cloud-voice.json` or a cue. `setCookie` is the media cookie of a traded
 * grant; `extra` are the headers of the route, set last. */
async function siteResponse(
  request: Request,
  env: Env,
  id: string,
  raw: string,
  setCookie: string | null | undefined,
  extra: readonly (readonly [string, string])[],
): Promise<Response> {
  const site = await readSite(env.BUNDLES, id);
  if (site == null) return text(404, "no video at this link");
  const { aula } = site;
  let path = decodePath(raw);
  if (path == null) return text(404, "not found");
  /** The response of `body` with `headers`, the headers of the route and the cookie. */
  const respond = (body: BodyInit | null | undefined, headers: Headers, status: number): Response => {
    for (const [name, value] of extra) headers.set(name, value);
    if (setCookie != null) headers.append("Set-Cookie", setCookie);
    return new Response(request.method === "HEAD" ? null : body, { status, headers });
  };
  if (path === CLOUD_VOICE_FILE) {
    if (site.cloud == null) return text(404, "this build made no cue of cloud/voice");
    const headers = new Headers({
      "Content-Type": "application/json",
      "Cache-Control": "private, max-age=31536000, immutable",
      "Cross-Origin-Resource-Policy": "same-origin",
    });
    return respond(JSON.stringify(site.cloud), headers, 200);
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
    return respond(object.body, headers, 200);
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
    return respond(object.body, headers, 200);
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
  if (etagMatches(request.headers.get("If-None-Match"), etag)) return respond(null, headers, 304);
  const fetched = await fileBody(env.BUNDLES, site, path, request.headers.get("Range"));
  if (fetched == null) return text(404, "not found");
  for (const [name, value] of fetched.headers) headers.set(name, value);
  if (request.method === "HEAD") {
    await fetched.body?.cancel();
    return respond(null, headers, fetched.status);
  }
  const base = respond(fetched.body, headers, fetched.status);
  return path.endsWith(".html") && fetched.status === 200 && site.cloud != null ? markCloudVoice(base) : base;
}

/** Whether an If-None-Match header names the ETag `etag`: the tag, a weak tag, or `*`. */
function etagMatches(header: string | null | undefined, etag: string): boolean {
  if (header == null) return false;
  return header.split(",").some((one) => {
    const tag = one.trim();
    return tag === "*" || tag === etag || tag === `W/${etag}`;
  });
}

/** Adds `<meta name="aula-voice" content="cloud/voice">` to the `<head>` of an HTML page of a site
 * whose build made the cues of `cloud/voice`: the player adds the voice to its menu. */
function markCloudVoice(page: Response): Response {
  const rewritten = new HTMLRewriter()
    .on("head", {
      element(element) {
        element.append('<meta name="aula-voice" content="cloud/voice">', { html: true });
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
