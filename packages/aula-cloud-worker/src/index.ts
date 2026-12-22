// The Worker of aula-cloud: @beff/aula-cloud exports it, and an install (example/ of that package)
// deploys it with `npx aula-cloud wrangler` and `npx wrangler deploy`. See the README of @beff/aula-cloud.
//
// The Worker has two origins. The app (APP_URL) serves the web app (web.ts), the MCP server
// (`/mcp`) and its OAuth server (oauth.ts), the git URLs of the repositories (`/git/<repository>.git`),
// the links of the builds of the repositories (`/r/<repository>/@<commit>/<video>/`,
// `/r/<repository>/<video>/` for main: pages of the app that frame the video), and the CDN files
// (`/aula-cdn/<key>`, hosted.ts: a repository whose aula.json has the app as its `cloud` downloads
// them from here). The media origin (MEDIA_URL) serves each site at `/s/<id>/`: the files of its
// `dist/` from R2 behind the access check, and its player at `/s/<id>/aula-npm/` from
// npm/blobs/<sha256> of its player (player-files.ts) for anyone. The card of show (show.ts) reads
// the same files at `/card/<token>/s/<id>/` (the token of the tool watch, media-auth.ts), the
// player at `/aula-npm/<player id>/` and the CDN files at `/aula-cdn/<key>`, with CORS `*` and no
// cookie. The first folder of a path gives its kind: `aula-npm/`, then `aula-cdn/`, then the tar.
// On both routes the site has its host data (`aula-host.json`, contract 1: the player API of
// docs/contracts/build-play.md), from its record: the voice of its cues, the folder of
// its cues (`aula-cue/<hash>`, from R2) and the base URL of the CDN files. The page that runs the
// code of a bundle is on the media origin, so that code cannot act as the app.
//
// Cloudflare serves the files below `/app/` on both origins, and the Worker does not run for them
// (`run_worker_first` of wrangler.base.jsonc, scripts/build.ts).

import type { Capabilities } from "@beff/diy";
import { createMcpHandler } from "agents/mcp/server";
import { CDN_FOLDER, CONTRACT, HOST_FILE, type HostData } from "aula-cloud-core";
import { memoryStorage } from "aula-engine/run-storage";

import {
  type BindingsCapability,
  create,
  createRequest,
  type FetchCapability,
  type WallClockCapability,
} from "./capabilities.ts";
import { cacheControl, withCacheControl } from "./cache-control.ts";
import { decodePath, type Env, settings, text } from "./env.ts";
import { guard } from "./guard.ts";
import { readCdn } from "./hosted.ts";
import { ISOLATION } from "./isolation.ts";
import { authorizeMedia, mediaRedirect, validCardToken } from "./media-auth.ts";
import { mcpServer } from "./mcp.ts";
import { authorize, clientCallback, grantName, grantUser, oauthServer } from "./oauth.ts";
import { callback, webSignIn } from "./session.ts";
import { limitMcpRequest } from "./rate.ts";
import { CUE_FOLDER, fileBody, readSite, siteFile } from "./site.ts";
import { sitePipeline } from "./records.ts";
import { readPipeline } from "./build.ts";
import { CUE_HASH, cueKey } from "./narration.ts";
import { web } from "./web.ts";
import { blobKey, readPlayer } from "./player-files.ts";

// The Durable Objects of the pipelines and the publish lock, the Workflow, and the entrypoints of the
// Container's requests (build.ts). The gate of `buildsAtOnce` (gate.ts).
export { Build, Hosted, Pipeline, Publisher, Registry, Source } from "./build.ts";
export { BuildGate } from "./gate.ts";
// The narration of the voice of aula-cloud in the Container, and the `AI` binding of `aula-cloud wrangler
// --dev` (narration-worker.ts, narration.ts).
export { DevAI, Narration } from "./narration-worker.ts";

/** The MCP server: the OAuth server (oauth.ts) lets in only a call with a token of the app, and
 * gives the props of its grant, with the user, in ctx.props. A tool call over a limit of the
 * install gets HTTP 429 before the MCP server handles it (rate.ts). */
const mcp: ExportedHandlerFetchHandler<Env> = async (request, env, ctx) => {
  const capabilities = create(env);
  const user = grantUser(ctx.props);
  const limited = await limitMcpRequest(capabilities, user, request);
  if (limited != null) return limited;
  return createMcpHandler(() => mcpServer(capabilities, user, grantName(ctx.props)), { route: "/mcp" })(
    request,
    env,
    ctx,
  );
};

/** Each request but the OAuth server's own and /mcp. A request is an entry (ADR 19): it has its own
 * `runStorage`, which closes when the answer is ready. */
const app: ExportedHandlerFetchHandler<Env> = async (request, env) => {
  await using runStorage = memoryStorage();
  const capabilities = createRequest(env, runStorage);
  const config = settings(capabilities.bindings);
  const url = new URL(request.url);
  if (url.host === config.media.host) return await media(capabilities, request, url);
  if (url.pathname === "/authorize") return await authorize(capabilities, request);
  if (url.pathname === "/callback") {
    const signedIn = webSignIn(request, url)
      ? await callback(capabilities, request, url)
      : await clientCallback(capabilities, request, url);
    return isolated(signedIn);
  }
  const repository = /^\/git\/([^/]+)\.git(\/.*)$/.exec(url.pathname);
  if (repository?.[1] != null && repository[2] != null)
    return await guard(capabilities, request, repository[1], repository[2]);
  if (url.pathname.startsWith(`/${CDN_FOLDER}`)) return await cdnFile(capabilities, request, url.pathname);
  // The web app: its pages are isolated too, so that the players in their frames are.
  return isolated((await web(capabilities, request)) ?? text(404, "not found"));
};

export default {
  fetch: async (request, env, ctx) =>
    withCacheControl(await oauthServer(create(env), { mcp, app }).fetch(request, env, ctx)),
} satisfies ExportedHandler<Env>;

/** The headers of a file of the card URL (`/card/<token>/s/<id>/`) and of the player
 * (`/aula-npm/<player id>/`): the nested frame of the card has an opaque origin and sends no cookie, and the
 * token in the path (or none, for the player) is the access. */
const OPEN = [
  ["Access-Control-Allow-Origin", "*"],
  ["Cross-Origin-Resource-Policy", "cross-origin"],
] as const;

/** `response` with the `OPEN` headers. */
function opened(response: Response): Response {
  const open = new Response(response.body, response);
  for (const [name, value] of OPEN) open.headers.set(name, value);
  return open;
}

/** The media origin: the player at /aula-npm/<player id>/<path> and the CDN files at
 * /aula-cdn/<key>, for anyone; /s/<id>/<path> with the grant or cookie of a site, and
 * /card/<token>/s/<id>/<path> with the token of a card URL, but the player of the site at
 * `aula-npm/<path>` of both, for anyone. */
async function media(
  capabilities: Capabilities<FetchCapability | WallClockCapability | BindingsCapability>,
  request: Request,
  url: URL,
): Promise<Response> {
  const player = /^\/aula-npm\/([0-9a-f]{64})\/(.*)$/.exec(url.pathname);
  if (player?.[1] != null) return playerFile(capabilities, request, player[1], player[2] ?? "", OPEN);
  // The CDN files, as on the app: the card in Claude may connect only to this origin.
  if (url.pathname.startsWith(`/${CDN_FOLDER}`)) return cdnFile(capabilities, request, url.pathname);
  const site = /^(?:\/card\/[^/]+)?\/s\/([a-z2-7]+)\/aula-npm\/(.*)$/.exec(url.pathname);
  if (site?.[1] != null) {
    const record = await readSite(capabilities, site[1]);
    if (record == null) return text(404, "no video at this link");
    const extra = url.pathname.startsWith("/card/") ? OPEN : [];
    return playerFile(capabilities, request, record.player, site[2] ?? "", extra);
  }
  const card = /^\/card\/([^/]+)\/s\/([a-z2-7]+)\/(.*)$/.exec(url.pathname);
  if (card?.[1] != null && card[2] != null) {
    // A refusal is open too: the frame reads its message (an expired link) and shows it.
    if (!(await validCardToken(capabilities, card[1], card[2])))
      return opened(text(403, "this card link is not valid or has expired"));
    return opened(await siteResponse(capabilities, request, card[2], card[3] ?? "", null, OPEN));
  }
  const match = /^\/s\/([a-z2-7]+)\/(.*)$/.exec(url.pathname);
  const id = match?.[1];
  if (id == null) return text(404, "not found");
  const access = await authorizeMedia(capabilities, request, url, id);
  if ("denied" in access) return access.denied;
  const { setCookie, redirect } = access;
  if (redirect != null) return mediaRedirect(redirect, setCookie);
  return siteResponse(capabilities, request, id, match?.[2] ?? "", setCookie, []);
}

/** The file at `path` of the player `id` (a path in `aula-npm/`): its blob in R2 and its headers,
 * or null when the player does not have it. The ETag is its SHA-256: a blob never changes. */
async function playerBlob(
  capabilities: Capabilities<BindingsCapability>,
  id: string,
  path: string,
): Promise<{ readonly body: ReadableStream; readonly headers: Headers } | null | undefined> {
  const player = await readPlayer(capabilities, id);
  const file = player != null && Object.hasOwn(player, path) ? player[path] : null;
  if (file == null) return null;
  const object = await capabilities.bindings.BUNDLES.get(blobKey(file.sha256));
  if (object == null) return null;
  const headers = new Headers({ "Content-Type": file.type, ETag: JSON.stringify(file.sha256) });
  for (const [name, value] of ISOLATION) headers.set(name, value);
  return { body: object.body, headers };
}

/** A file of the player `id`, for anyone: its bytes are the bytes of the published CLI. At
 * `/aula-npm/<id>/`, each video with the same player bytes has the same URL, so a browser keeps one
 * copy of the engine. `extra` are the headers of the route, set last. */
async function playerFile(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  id: string,
  raw: string,
  extra: readonly (readonly [string, string])[],
): Promise<Response> {
  const path = decodePath(raw);
  const blob = path == null ? null : await playerBlob(capabilities, id, path);
  if (path == null || blob == null) return text(404, "not found");
  const { body, headers } = blob;
  headers.set("Cache-Control", await cacheControl(path, false));
  for (const [name, value] of extra) headers.set(name, value);
  return whole(request, body, headers);
}

/** A file of the site `id` after its access check: a file of its tar, its host data
 * (`aula-host.json`, contract 1) or a cue. `setCookie` is the media cookie of a traded grant;
 * `extra` are the headers of the route, set last. */
async function siteResponse(
  capabilities: Capabilities<BindingsCapability>,
  request: Request,
  id: string,
  raw: string,
  setCookie: string | null | undefined,
  extra: readonly (readonly [string, string])[],
): Promise<Response> {
  const site = await readSite(capabilities, id);
  if (site == null) return text(404, "no video at this link");
  let path = decodePath(raw);
  if (path == null) return text(404, "not found");
  /** The response of `body` with `headers`, the headers of the route and the cookie. */
  const respond = (body: BodyInit | null | undefined, headers: Headers, status: number): Response => {
    for (const [name, value] of extra) headers.set(name, value);
    if (setCookie != null) headers.append("Set-Cookie", setCookie);
    return new Response(request.method === "HEAD" ? null : body, { status, headers });
  };
  if (path === HOST_FILE) {
    // The CDN files are in the CDN folder of this origin, the cues in the folder of the site.
    const pipeline = await sitePipeline(capabilities, id);
    const result = pipeline == null ? null : await readPipeline(capabilities, pipeline);
    if (result == null || "errors" in result) return text(404, "this site has no passed narration");
    const videos = result.narrators;
    const narrators = result.preparedVoices;
    const host: HostData = {
      contract: CONTRACT,
      app: settings(capabilities.bindings).app.origin,
      cdn: `/${CDN_FOLDER}`,
      narration: { narrators, videos, cueFolder: `${CUE_FOLDER}/` },
    };
    const headers = new Headers({
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Cross-Origin-Resource-Policy": "same-origin",
    });
    return respond(JSON.stringify(host), headers, 200);
  }
  if (path.startsWith(`${CUE_FOLDER}/`)) {
    const hash = path.slice(CUE_FOLDER.length + 1);
    // The build made each cue that its player asks for: a cue that R2 does not have is a defect.
    const object = CUE_HASH.test(hash) ? await capabilities.bindings.BUNDLES.get(cueKey(hash)) : null;
    if (object == null) return text(404, "aula-cloud has no such cue");
    const headers = new Headers({
      "Content-Type": "application/octet-stream",
      ETag: object.httpEtag,
      "Cache-Control": await cacheControl(path, true),
      "Cross-Origin-Resource-Policy": "same-origin",
    });
    return respond(object.body, headers, 200);
  }
  if (path === "" || path.endsWith("/")) path += "index.html";
  if (siteFile(site, path) == null) return text(404, "not found");
  const etag = JSON.stringify(`${id}:${path}`);
  const headers = new Headers();
  headers.set("ETag", etag);
  headers.set("Cache-Control", await cacheControl(path, true));
  for (const [name, value] of ISOLATION) headers.set(name, value);
  // The page of a video plays in a frame of the web app, on the app's origin.
  if (path.endsWith(".html")) headers.set("Cross-Origin-Resource-Policy", "cross-origin");
  if (etagMatches(request.headers.get("If-None-Match"), etag)) return respond(null, headers, 304);
  const fetched = await fileBody(capabilities, site, path, request.headers.get("Range"));
  if (fetched == null) return text(404, "not found");
  for (const [name, value] of fetched.headers) headers.set(name, value);
  // A range that the file does not have is an error: its answer is no part of the file.
  if (!fetched.ok) headers.delete("Cache-Control");
  if (request.method === "HEAD") {
    await fetched.body?.cancel();
    return respond(null, headers, fetched.status);
  }
  return respond(fetched.body, headers, fetched.status);
}

/** The answer of `body` with `headers`: 304 when the request has the `ETag` of `headers`. */
async function whole(request: Request, body: ReadableStream, headers: Headers): Promise<Response> {
  const etag = headers.get("ETag");
  const known = etag != null && etagMatches(request.headers.get("If-None-Match"), etag);
  if (!known && request.method !== "HEAD") return new Response(body, { headers });
  await body.cancel();
  return new Response(null, { status: known ? 304 : 200, headers });
}

/** Whether an If-None-Match header names the ETag `etag`: the tag, a weak tag, or `*`. */
function etagMatches(header: string | null | undefined, etag: string): boolean {
  if (header == null) return false;
  return header.split(",").some((one) => {
    const tag = one.trim();
    return tag === "*" || tag === etag || tag === `W/${etag}`;
  });
}

/** The CDN file at `/aula-cdn/<key>` (`readCdn`), for anyone, on both origins: the CLI of a root
 * whose `cloud` is the app, and the players of its pages on other origins (CORS). 404 when aula's
 * CDN does not have it either. */
async function cdnFile(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  request: Request,
  raw: string,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return text(405, "get a CDN file with GET");
  const key = decodePath(raw.slice(CDN_FOLDER.length + 1));
  const hosted = key == null ? null : await readCdn(capabilities, key);
  if (key == null || hosted == null) return text(404, "not found");
  if ("refused" in hosted) return text(404, `this app cannot get this CDN file: ${hosted.refused.message}`);
  const { body, etag } = hosted.file;
  const headers = new Headers({
    ...(etag == null ? {} : { ETag: etag }),
    "Cache-Control": await cacheControl(key, false),
    "Access-Control-Allow-Origin": "*",
    "Cross-Origin-Resource-Policy": "cross-origin",
  });
  return whole(request, body, headers);
}

function isolated(page: Response): Response {
  const response = new Response(page.body, page);
  for (const [name, value] of ISOLATION) response.headers.set(name, value);
  return response;
}
