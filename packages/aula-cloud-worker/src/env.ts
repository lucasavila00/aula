// The bindings and the settings of the Worker. The wrangler.jsonc of an install (example/ of
// @beff/aula-cloud) has the bindings, and the settings as vars; UPLOAD_SECRET and OIDC_CLIENT_SECRET are
// secrets of the Worker. `wrangler dev` reads both from .dev.vars too.

import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";

import type { Builder } from "./build.ts";

declare global {
  namespace Cloudflare {
    // The exports of the Worker, for ctx.exports (the entrypoints that the Container's requests go to).
    interface GlobalProps {
      mainModule: typeof import("./index.ts");
      durableNamespaces: "Builder";
    }
  }
}

export interface Env {
  readonly APP_URL?: string | null | undefined;
  readonly MEDIA_URL?: string | null | undefined;
  readonly OIDC_ISSUER?: string | null | undefined;
  readonly OIDC_CLIENT_ID?: string | null | undefined;
  readonly OIDC_CLIENT_SECRET?: string | null | undefined;
  readonly UPLOAD_SECRET?: string | null | undefined;
  readonly AULA_LANGUAGE?: string | null | undefined;
  readonly VISIBILITY?: string | null | undefined;
  /** The registry of a player package: npm, or the fake registry of the cloud tests. */
  readonly PLAYER_REGISTRY?: string | null | undefined;
  /** The D1 database: the builds and deployments records (records.ts makes its tables). */
  readonly DB: D1Database;
  /** The web app's files: dist/public/ of @beff/aula-cloud. */
  readonly ASSETS: Fetcher;
  /** The uploads. */
  readonly BUNDLES: R2Bucket;
  /** The source of the repositories: one git repository for each. */
  readonly ARTIFACTS: Artifacts;
  /** The builds: a Durable Object with a Container for each (build.ts). */
  readonly BUILDER: DurableObjectNamespace<Builder>;
  /** The clients, grants and tokens of the OAuth server of the MCP clients (oauth.ts). */
  readonly OAUTH_KV: KVNamespace;
  /** The helpers of that server, which it gives each request that it passes on to the app. */
  readonly OAUTH_PROVIDER?: OAuthHelpers | null | undefined;
}

/** The largest upload: 500 MB. */
const MAX_UPLOAD_BYTES = 500_000_000;

/** The settings that the Worker reads. */
export interface Settings {
  readonly app: URL;
  readonly media: URL;
  readonly issuer: string;
  /** The client of the app at the issuer: the web app and the OAuth server of the MCP clients
   * sign in with it (session.ts, oauth.ts). */
  readonly clientId: string;
  /** The secret of that client. */
  readonly clientSecret: string;
  readonly secret: string;
  readonly maxBytes: number;
  /** The language of the repositories that the app builds: R2 has its hosted files. */
  readonly language: string;
  /** Who is a reader of the published videos: anyone on a public install, only a signed-in member on a private one. */
  readonly visibility: "public" | "private";
}

function setting(
  env: Env,
  name:
    | "APP_URL"
    | "MEDIA_URL"
    | "OIDC_ISSUER"
    | "OIDC_CLIENT_ID"
    | "OIDC_CLIENT_SECRET"
    | "UPLOAD_SECRET"
    | "AULA_LANGUAGE",
): string {
  const value = env[name];
  if (value == null || value === "") {
    throw new Error(
      name === "UPLOAD_SECRET" || name === "OIDC_CLIENT_SECRET"
        ? `${name} is not set: run npx wrangler secret put ${name}`
        : `${name} is not set: add it to the vars of wrangler.jsonc, then run npx wrangler deploy`,
    );
  }
  return value;
}

/** The visibility of the app: public or private, or private when unset. */
function visibility(env: Env): "public" | "private" {
  const value = env.VISIBILITY;
  if (value == null || value === "") return "private";
  if (value === "public" || value === "private") return value;
  throw new Error(`VISIBILITY is ${value}: use public or private`);
}

export function settings(env: Env): Settings {
  const app = new URL(setting(env, "APP_URL"));
  const media = new URL(setting(env, "MEDIA_URL"));
  if (app.origin === media.origin) throw new Error("APP_URL and MEDIA_URL must be two origins");
  return {
    app,
    media,
    issuer: setting(env, "OIDC_ISSUER"),
    clientId: setting(env, "OIDC_CLIENT_ID"),
    clientSecret: setting(env, "OIDC_CLIENT_SECRET"),
    secret: setting(env, "UPLOAD_SECRET"),
    maxBytes: MAX_UPLOAD_BYTES,
    language: setting(env, "AULA_LANGUAGE"),
    visibility: visibility(env),
  };
}

/** A plain text answer. */
export const text = (status: number, message: string): Response =>
  new Response(`${message}\n`, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/** The path of a URL, or null when it is not valid percent-encoding. */
export function decodePath(path: string): string | null | undefined {
  try {
    return decodeURIComponent(path);
  } catch {
    return null;
  }
}
