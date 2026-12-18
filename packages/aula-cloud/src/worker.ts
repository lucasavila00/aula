// The source of the Worker that `aula-cloud init` writes (`src/index.js` and `src/tar.js` of the
// project). It is JavaScript for Wrangler, kept here as text: aula does not run it, the project
// does. `packages/web-tests/tests/cloud.spec.ts` runs it with `npm run dev`.
//
// The Worker has two origins. The app (APP_URL) serves the MCP server (`/mcp`, one tool:
// `upload`), the upload URL, the links (`/v/<id>/`) and the players. The media origin (MEDIA_URL)
// serves each upload at `/s/<id>/`: the files of `aula site` from R2, and the files of the player
// of its aula version from the static assets. The page that runs the code of a bundle is on the
// media origin, so that code cannot act as the app.

/** `src/index.js` of the project. */
export const WORKER = String.raw`// The Worker of aula-cloud (npx @beff/aula-cloud init). See README.md.
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { createRemoteJWKSet, errors, jwtVerify } from "jose";

import { readTar, Refusal } from "./tar.js";

// The headers of a cross-origin isolated page (isolation-headers of aula's engine).
const ISOLATION = [
  ["Cross-Origin-Opener-Policy", "same-origin"],
  ["Cross-Origin-Embedder-Policy", "require-corp"],
  ["Cross-Origin-Resource-Policy", "same-origin"],
];
/** How long an upload URL works. */
const UPLOAD_SECONDS = 3600;
/** The files of the player in a folder of aula site: the app serves its own copy of them. */
const PLAYER_FILES = /^(assets\/|isolation\.js$)/;
const MANIFEST = "aula-bundle.json";
const encoder = new TextEncoder();

/** The settings of wrangler.jsonc (vars) and .dev.vars. */
function settings(env) {
  for (const name of ["APP_URL", "MEDIA_URL", "OIDC_ISSUER", "UPLOAD_SECRET", "MAX_UPLOAD_BYTES"]) {
    if (!env[name]) throw new Error(name + " is not set: set it in wrangler.jsonc (a secret: npx wrangler secret put " + name + ")");
  }
  const app = new URL(env.APP_URL);
  const media = new URL(env.MEDIA_URL);
  if (app.origin === media.origin) throw new Error("APP_URL and MEDIA_URL must be two origins");
  return { app, media, issuer: env.OIDC_ISSUER, secret: env.UPLOAD_SECRET, maxBytes: Number(env.MAX_UPLOAD_BYTES) };
}

export default {
  async fetch(request, env, ctx) {
    const config = settings(env);
    const url = new URL(request.url);
    if (url.host === config.media.host) return media(request, url, env, config);
    if (url.pathname === "/.well-known/oauth-protected-resource" || url.pathname === "/.well-known/oauth-protected-resource/mcp") {
      return Response.json({
        resource: config.app.origin,
        authorization_servers: [config.issuer],
        bearer_methods_supported: ["header"],
      });
    }
    if (url.pathname === "/mcp") {
      if (!(await signedIn(request, config))) return unauthorized(config);
      return createMcpHandler(() => mcpServer(env, config), { route: "/mcp" })(request, env, ctx);
    }
    const upload = /^\/upload\/([^/]+)$/.exec(url.pathname);
    if (upload != null) {
      if (request.method !== "POST") return text(405, "send the folder of aula site with POST");
      return receive(request, env, config, upload[1]);
    }
    const link = /^\/v\/([a-z2-7]+)\/$/.exec(url.pathname);
    if (link != null) {
      const site = await env.BUNDLES.get("sites/" + link[1] + ".json");
      if (site == null) return text(404, "no video at this link");
      const { open } = await site.json();
      return Response.redirect(config.media.origin + "/s/" + link[1] + "/" + open, 302);
    }
    return isolated(await env.ASSETS.fetch(request));
  },
};

/** The MCP server of a request: the tool upload. */
function mcpServer(env, config) {
  const server = new McpServer({ name: "aula-cloud", version: "1.0.0" });
  server.registerTool(
    "upload",
    {
      description:
        "Gives a URL that takes one video site of aula and answers with its link. Build the site first (npx aula site out/), then send the folder as a tar with the command of the answer.",
    },
    async () => {
      const url = config.app.origin + "/upload/" + (await uploadToken(config.secret));
      return {
        content: [
          {
            type: "text",
            text:
              "Upload URL (it works one time, for one hour): " + url + "\n" +
              "Send the folder that aula site wrote; its player files (assets/) can stay out:\n" +
              "tar -C out -c --exclude=./assets . | curl --fail-with-body --data-binary @- " + url + "\n" +
              "The answer is the link of the video.",
          },
        ],
      };
    },
  );
  return server;
}

// The token check: an OIDC access token of the issuer, for the app (its audience).

let keySet = null;

/** The keys of the issuer, from its OIDC discovery. */
async function issuerKeys(issuer) {
  if (keySet != null && keySet.issuer === issuer) return keySet.keys;
  const answer = await fetch(issuer.replace(/\/$/, "") + "/.well-known/openid-configuration");
  if (!answer.ok) throw new Error("the issuer " + issuer + " gave " + answer.status + " for its OIDC discovery");
  const { jwks_uri } = await answer.json();
  keySet = { issuer, keys: createRemoteJWKSet(new URL(jwks_uri)) };
  return keySet.keys;
}

async function signedIn(request, config) {
  const bearer = /^Bearer (.+)$/.exec(request.headers.get("Authorization") ?? "");
  if (bearer == null) return false;
  const keys = await issuerKeys(config.issuer);
  try {
    await jwtVerify(bearer[1], keys, { issuer: config.issuer, audience: config.app.origin });
    return true;
  } catch (error) {
    if (error instanceof errors.JOSEError) return false;
    throw error;
  }
}

function unauthorized(config) {
  return new Response("upload needs a token of " + config.issuer + " for " + config.app.origin + "\n", {
    status: 401,
    headers: {
      "WWW-Authenticate":
        'Bearer resource_metadata="' + config.app.origin + '/.well-known/oauth-protected-resource"',
    },
  });
}

// The upload URL: <payload>.<HMAC of the payload>, the payload { id, exp } in base64url. The id
// is the id of the link. The URL works one time: R2 keeps used/<id>.

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(text) {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

const hmacKey = (secret) =>
  crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

/** 12 random letters and digits of base32: the id of a link. */
function randomId() {
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => alphabet[byte & 31]).join("");
}

async function uploadToken(secret) {
  const claims = { id: randomId(), exp: Math.floor(Date.now() / 1000) + UPLOAD_SECONDS };
  const payload = base64url(encoder.encode(JSON.stringify(claims)));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(payload));
  return payload + "." + base64url(new Uint8Array(signature));
}

/** The claims of an upload token, or null when this app did not sign it. */
async function readToken(token, secret) {
  const [payload, signature, ...rest] = token.split(".");
  const bytes = fromBase64url(signature ?? "");
  if (!payload || bytes == null || rest.length > 0) return null;
  const valid = await crypto.subtle.verify("HMAC", await hmacKey(secret), bytes, encoder.encode(payload));
  if (!valid) return null;
  return JSON.parse(new TextDecoder().decode(fromBase64url(payload)));
}

// The upload: a tar of the folder of aula site. The app runs none of its code: it stores the
// files in R2 at sites/<id>/, checks each aula-bundle.json, and writes sites/<id>.json last.

async function receive(request, env, config, token) {
  const claims = await readToken(token, config.secret);
  if (claims == null) return text(401, "this is not an upload URL of this app: call the tool upload for one");
  if (claims.exp * 1000 < Date.now()) return text(401, "this upload URL expired: call the tool upload for a new one");
  const used = "used/" + claims.id;
  if ((await env.BUNDLES.head(used)) != null) return text(401, "this upload URL was used: call the tool upload for a new one");
  await env.BUNDLES.put(used, "");
  const tooLarge = new Refusal(413, "the upload is larger than " + megabytes(config.maxBytes) + " MB");
  if (Number(request.headers.get("Content-Length") ?? 0) > config.maxBytes) return text(413, tooLarge.message);
  if (request.body == null) return text(400, "the upload is empty: send the folder that aula site wrote, as a tar");
  const stored = [];
  try {
    const upload = await store(request.body, env.BUNDLES, "sites/" + claims.id + "/", config.maxBytes, tooLarge, stored);
    const site = await check(upload, env, config);
    await env.BUNDLES.put("sites/" + claims.id + ".json", JSON.stringify(site));
    return text(201, config.app.origin + "/v/" + claims.id + "/");
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    for (let at = 0; at < stored.length; at += 1000) await env.BUNDLES.delete(stored.slice(at, at + 1000));
    return text(error.status, error.message);
  }
}

const megabytes = (bytes) => Math.round(bytes / 1e6);

/** Stores each file of the tar in R2 under prefix (keys in stored), but the player's files.
 * Gives the size of each file and the text of each aula-bundle.json. */
async function store(body, bucket, prefix, limit, tooLarge, stored) {
  const files = new Map();
  const manifests = new Map();
  await readTar(body, limit, tooLarge, async (path, size, data) => {
    if (PLAYER_FILES.test(path)) return;
    const key = prefix + path;
    stored.push(key);
    files.set(path, size);
    const options = { httpMetadata: { contentType: contentType(path) } };
    if (path === MANIFEST || path.endsWith("/" + MANIFEST) || size === 0) {
      const parts = [];
      for await (const chunk of data) parts.push(chunk);
      const bytes = concat(parts);
      if (path.endsWith(MANIFEST)) manifests.set(path, new TextDecoder().decode(bytes));
      await bucket.put(key, bytes, options);
      return;
    }
    const stream = new FixedLengthStream(size);
    const writer = stream.writable.getWriter();
    const put = bucket.put(key, stream.readable, options).then(() => null, (error) => error);
    try {
      for await (const chunk of data) await writer.write(chunk);
      await writer.close();
    } catch (error) {
      await writer.abort(error);
      await put;
      throw error;
    }
    const failed = await put;
    if (failed != null) throw failed;
  });
  return { files, manifests };
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** The manifest in text, or null when it is not one of a video bundle of aula. */
function parseManifest(text) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof json !== "object" || json == null || json.format !== 1) return null;
  if (typeof json.aula !== "string" || !/^[0-9A-Za-z.+-]+$/.test(json.aula)) return null;
  if (typeof json.entry !== "string" || !Array.isArray(json.files)) return null;
  const files = json.files;
  if (!files.every((file) => typeof file?.path === "string" && typeof file?.bytes === "number")) return null;
  if (!files.some((file) => file.path === json.entry)) return null;
  return json;
}

/** The checks of an upload: what sites/<id>.json keeps (the aula version, and the path that the
 * link opens), or a refusal. */
async function check({ files, manifests }, env, config) {
  if (manifests.size === 0) {
    throw new Refusal(400, "the upload has no " + MANIFEST + ": send the folder that aula site wrote (tar -C out -c .)");
  }
  if (![...files.keys()].some((path) => /^site-[0-9a-f]+\.json$/.test(path))) {
    throw new Refusal(400, "the upload has no site list (site-<build>.json): send the whole folder that aula site wrote, not one video of it");
  }
  let aula = null;
  for (const [path, text] of manifests) {
    const folder = path.slice(0, -MANIFEST.length);
    const manifest = parseManifest(text);
    if (manifest == null) throw new Refusal(400, path + " is not the manifest of a video bundle of aula");
    for (const file of manifest.files) {
      if (files.get(folder + file.path) !== file.bytes) {
        throw new Refusal(400, path + " lists " + file.path + " (" + file.bytes + " bytes), and the upload does not have it");
      }
    }
    if (aula != null && aula !== manifest.aula) {
      throw new Refusal(400, "the upload has bundles of aula " + aula + " and " + manifest.aula + ": make the site again with one version");
    }
    aula = manifest.aula;
  }
  const player = await env.ASSETS.fetch(new Request(config.app.origin + "/players/" + aula + "/aula-player.json"));
  if (!player.ok) throw new Refusal(400, "no player for aula " + aula);
  const open = manifests.size === 1 ? [...manifests.keys()][0].slice(0, -MANIFEST.length) : "";
  return { aula, open };
}

// The media origin: /s/<id>/<path>, the files of an upload, and the player of its aula version.

async function media(request, url, env, config) {
  const match = /^\/s\/([a-z2-7]+)\/(.*)$/.exec(url.pathname);
  if (match == null) return text(404, "not found");
  const site = await env.BUNDLES.get("sites/" + match[1] + ".json");
  if (site == null) return text(404, "no video at this link");
  const { aula } = await site.json();
  let path;
  try {
    path = decodeURIComponent(match[2]);
  } catch {
    return text(404, "not found");
  }
  if (path === "" || path.endsWith("/")) path += "index.html";
  if (PLAYER_FILES.test(path)) {
    return isolated(await env.ASSETS.fetch(new Request(config.app.origin + "/players/" + aula + "/" + path, request)));
  }
  const object = await env.BUNDLES.get("sites/" + match[1] + "/" + path);
  if (object == null) return text(404, "not found");
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("ETag", object.httpEtag);
  // A link never changes what it plays.
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  for (const [name, value] of ISOLATION) headers.set(name, value);
  return new Response(request.method === "HEAD" ? null : object.body, { headers });
}

function isolated(asset) {
  const response = new Response(asset.body, asset);
  for (const [name, value] of ISOLATION) response.headers.set(name, value);
  return response;
}

const text = (status, message) =>
  new Response(message + "\n", { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

const TYPES = {
  html: "text/html; charset=utf-8",
  js: "text/javascript",
  css: "text/css",
  json: "application/json",
  map: "application/json",
  md: "text/markdown; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  wasm: "application/wasm",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  webm: "video/webm",
  wav: "audio/wav",
  mp3: "audio/mpeg",
  ttf: "font/ttf",
  otf: "font/otf",
  woff: "font/woff",
  woff2: "font/woff2",
};

function contentType(path) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return (dot > 0 && TYPES[name.slice(dot + 1).toLowerCase()]) || "application/octet-stream";
}
`;

/** `src/tar.js` of the project: a reader of a tar stream, as GNU tar and bsdtar write it. */
export const TAR = String.raw`// Reads a tar stream (ustar, with the long names of GNU tar and of pax), one file at a time, with
// no file in memory. Each file goes to onFile(path, size, data): data gives its bytes in chunks.
// A path out of the folder, or a stream that is not a tar, is a refusal (400).

/** An upload that the app refuses: the status and the message of its answer. */
export class Refusal extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const notTar = (why) => new Refusal(400, "the upload is not a tar of the folder of aula site (" + why + ")");

/** The bytes of a stream, with no more than limit in all. */
class Input {
  constructor(body, limit, tooLarge) {
    this.reader = body.getReader();
    this.buffer = new Uint8Array(0);
    this.offset = 0;
    this.total = 0;
    this.limit = limit;
    this.tooLarge = tooLarge;
  }

  get ready() {
    return this.buffer.length - this.offset;
  }

  /** Reads until n bytes are ready; false at the end of the stream. */
  async fill(n) {
    while (this.ready < n) {
      const { value, done } = await this.reader.read();
      if (done) return false;
      this.total += value.length;
      if (this.total > this.limit) {
        // The rest is read too, so that the client gets the answer (Cloudflare caps a body).
        while (!(await this.reader.read()).done);
        throw this.tooLarge;
      }
      const rest = this.buffer.subarray(this.offset);
      this.buffer = new Uint8Array(rest.length + value.length);
      this.buffer.set(rest);
      this.buffer.set(value, rest.length);
      this.offset = 0;
    }
    return true;
  }

  /** The next n bytes, or null at the end of the stream. */
  async take(n) {
    if (!(await this.fill(n))) return null;
    const out = this.buffer.subarray(this.offset, this.offset + n);
    this.offset += n;
    return out;
  }

  /** The next 1 to n bytes, or null at the end of the stream. */
  async some(n) {
    if (this.ready === 0 && !(await this.fill(1))) return null;
    const out = this.buffer.subarray(this.offset, this.offset + Math.min(n, this.ready));
    this.offset += out.length;
    return out;
  }
}

const decoder = new TextDecoder();

function field(bytes) {
  const end = bytes.indexOf(0);
  return decoder.decode(end < 0 ? bytes : bytes.subarray(0, end));
}

function octal(bytes) {
  const digits = field(bytes).trim();
  if (!/^[0-7]+$/.test(digits)) throw notTar("a header has no size");
  return parseInt(digits, 8);
}

/** The path of a pax header (records "<length> <key>=<value>\n"), or null. */
function paxPath(bytes) {
  for (const record of decoder.decode(bytes).split("\n")) {
    const match = /^\d+ path=(.*)$/.exec(record);
    if (match != null) return match[1];
  }
  return null;
}

/** The path of an entry from the folder, or null for the folder itself. */
function clean(name) {
  let path = name;
  while (path.startsWith("./")) path = path.slice(2);
  if (path === "" || path === ".") return null;
  if (path.startsWith("/") || path.includes("\\") || path.split("/").some((part) => part === "" || part === "." || part === "..")) {
    throw new Refusal(400, "the upload has the path " + name + ", which is out of its folder");
  }
  return path;
}

export async function readTar(body, limit, tooLarge, onFile) {
  const input = new Input(body, limit, tooLarge);
  let longName = null;
  for (;;) {
    const header = await input.take(512);
    if (header == null) throw notTar("it has no end block");
    if (header.every((byte) => byte === 0)) return;
    if (field(header.subarray(257, 262)) !== "ustar") throw notTar("a header is not ustar");
    const size = octal(header.subarray(124, 136));
    const type = String.fromCharCode(header[156]);
    const prefix = field(header.subarray(345, 500));
    const name = longName ?? (prefix === "" ? "" : prefix + "/") + field(header.subarray(0, 100));
    longName = null;
    let remaining = size;
    async function* data() {
      while (remaining > 0) {
        const chunk = await input.some(remaining);
        if (chunk == null) throw notTar("a file is cut");
        remaining -= chunk.length;
        yield chunk;
      }
    }
    if (type === "L" || type === "x") {
      if (size > 65536) throw notTar("a long name is too long");
      const bytes = await input.take(size);
      if (bytes == null) throw notTar("a file is cut");
      remaining = 0;
      longName = type === "L" ? field(bytes) : paxPath(bytes);
    } else if (type === "0" || type === "\0" || type === "7") {
      const path = clean(name);
      if (path != null) await onFile(path, size, data());
    }
    for await (const _ of data());
    const padding = (512 - (size % 512)) % 512;
    if (padding > 0 && (await input.take(padding)) == null) throw notTar("a file is cut");
  }
}
`;
