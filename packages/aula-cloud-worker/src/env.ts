// The bindings and the settings of the Worker. The Wrangler config that `npx aula-cloud wrangler`
// writes has the bindings, and the settings of aula-cloud.jsonc as vars; OIDC_CLIENT_SECRET is a secret
// of the Worker. `wrangler dev` reads it from .dev.vars too.

import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { isLimit, LIMIT_VARS, type Limits, type LimitVar, limitsOf } from "aula-cloud-core";

import type { Pipeline, Publisher } from "./build.ts";
import type { BuildGate } from "./gate.ts";

declare global {
  namespace Cloudflare {
    // The exports of the Worker, for ctx.exports (the entrypoints that the Container's requests go to).
    interface GlobalProps {
      mainModule: typeof import("./index.ts");
      durableNamespaces: "Pipeline" | "Publisher" | "BuildGate";
    }
  }
}

/** The limits of the install, from `limits` of aula-cloud.jsonc (`npx aula-cloud wrangler` gives
 * each as a var). */
type LimitEnv = { readonly [Var in LimitVar]?: string | number | null | undefined };

export interface Env extends LimitEnv {
  readonly APP_URL?: string | null | undefined;
  readonly MEDIA_URL?: string | null | undefined;
  readonly OIDC_ISSUER?: string | null | undefined;
  readonly OIDC_CLIENT_ID?: string | null | undefined;
  readonly OIDC_CLIENT_SECRET?: string | null | undefined;
  readonly AULA_LANGUAGE?: string | null | undefined;
  /** Comma-separated voice IDs. An omitted setting enables all cloud voices of this language. */
  readonly CLOUD_VOICES?: string | null | undefined;
  /** The gate of `buildsAtOnce` (gate.ts). */
  readonly BUILD_GATE: DurableObjectNamespace<BuildGate>;
  /** Cloudflare AI, which speaks the voice of aula-cloud (narration.ts): the `AI` binding, or the entrypoint
   * `DevAI` with `aula-cloud wrangler --dev`. */
  readonly AI?:
    | {
        run(
          model: string,
          input: Readonly<Record<string, string>>,
          options?: { readonly returnRawResponse?: boolean | null | undefined } | null | undefined,
        ): unknown;
      }
    | null
    | undefined;
  /** The origin that the Worker gets a CDN file from when R2 does not have it: the fake CDN of
   * the cloud tests. Unset: aula's CDN (`hosted-origin` of the cloud component, hosted.ts). */
  readonly HOSTED_ORIGIN?: string | null | undefined;
  /** The D1 database: the records of the pipelines (records.ts), the names of the drafts (drafts.ts),
   * the starts of the hourly MCP limits (rate.ts) and the preferences. */
  readonly DB: D1Database;
  /** The web app's files: dist/public/ of @beff/aula-cloud. */
  readonly ASSETS: Fetcher;
  /** The sites, pipelines, players (`npm/`) and CDN files (`cdn/`). */
  readonly BUNDLES: R2Bucket;
  /** The source of the repositories: one git repository for each. */
  readonly ARTIFACTS: Artifacts;
  /** The pipelines: a Durable Object with a Container for each (build.ts). */
  readonly PIPELINE: DurableObjectNamespace<Pipeline>;
  /** The publish lock of each repository (build.ts). */
  readonly PUBLISHER: DurableObjectNamespace<Publisher>;
  /** The cache of git: the refs and the versions of each repository (cache.ts). */
  readonly CACHE: KVNamespace;
  /** The clients, grants and tokens of the OAuth server of the MCP clients (oauth.ts). */
  readonly OAUTH_KV: KVNamespace;
  /** The helpers of that server, which it gives each request that it passes on to the app. */
  readonly OAUTH_PROVIDER?: OAuthHelpers | null | undefined;
}

/** The largest site that a build stores: 500 MB. */
const MAX_SITE_BYTES = 500_000_000;

/** The settings that the Worker reads. */
export interface Settings {
  readonly app: URL;
  readonly media: URL;
  readonly issuer: string;
  /** The client of the app at the issuer: the web app and the OAuth server of the MCP clients
   * sign in with it (session.ts, oauth.ts). */
  readonly clientId: string;
  /** The secret of that client. It also signs the media grants and cookies (media-auth.ts). */
  readonly clientSecret: string;
  readonly maxBytes: number;
  /** The language of the repositories that the app builds: R2 has its hosted files. */
  readonly language: string;
  /** The limits that aula-cloud.jsonc gives each install. */
  readonly limits: Limits;
}

function limitSetting(env: Env, name: keyof Limits): number {
  const variable = LIMIT_VARS[name];
  const raw = env[variable];
  const fix = `set limits.${name} in aula-cloud.jsonc, then run npx aula-cloud wrangler and npx wrangler deploy`;
  if (raw == null || raw === "") throw new Error(`${variable} is not set: ${fix}`);
  const value = typeof raw === "number" ? raw : Number(raw);
  if (!isLimit(value)) throw new Error(`${variable} is not a whole number of 1 or more: ${fix}`);
  return value;
}

/** The field of aula-cloud.jsonc that gives each var. */
const FIELDS = {
  APP_URL: "app",
  MEDIA_URL: "media",
  OIDC_ISSUER: "issuer",
  OIDC_CLIENT_ID: "clientId",
  AULA_LANGUAGE: "language",
} as const;

function setting(
  env: Env,
  name: "APP_URL" | "MEDIA_URL" | "OIDC_ISSUER" | "OIDC_CLIENT_ID" | "OIDC_CLIENT_SECRET" | "AULA_LANGUAGE",
): string {
  const value = env[name];
  if (value == null || value === "") {
    throw new Error(
      name === "OIDC_CLIENT_SECRET"
        ? `${name} is not set: run npx wrangler secret put ${name}`
        : `${name} is not set: set ${FIELDS[name]} in aula-cloud.jsonc, then run npx aula-cloud wrangler and npx wrangler deploy`,
    );
  }
  return value;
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
    maxBytes: MAX_SITE_BYTES,
    language: setting(env, "AULA_LANGUAGE"),
    limits: limitsOf((name) => limitSetting(env, name)),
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
