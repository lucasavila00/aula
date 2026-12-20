// The OAuth server of the MCP clients (ADR 28): `@cloudflare/workers-oauth-provider` serves the
// discovery, dynamic client registration (/register) and the tokens (/token), and checks the
// token of each call of /mcp. Its tokens and grants are in the KV namespace OAUTH_KV. The issuer
// (OIDC_ISSUER, Cloudflare Access in production) is only the sign-in:
//
// 1. GET /authorize asks the person to allow the client (the consent page, `Authorize` of the
//    web app). POST /authorize sends the browser to the issuer, with the client of the app.
// 2. /callback (session.ts sends here each callback that the web app did not start) takes the
//    tokens of the code, checks the access token as the web app does, and gives the client a
//    code of the app. The grant keeps the refresh token of the issuer.
// 3. Each refresh of a token of the app first refreshes at the issuer. When the issuer refuses,
//    the app refuses too and deletes the grant: the client signs in again.

import type { Capabilities } from "@beff/diy";
import {
  AuthorizationError,
  authorizationErrorRedirect,
  GrantType,
  type OAuthHelpers,
  OAuthError,
  OAuthProvider,
  type TokenExchangeCallbackOptions,
  type TokenExchangeCallbackResult,
} from "@cloudflare/workers-oauth-provider";
import type { AuthorizeProps } from "aula-cloud-core";
import { decodeJwt } from "jose";

import { validToken } from "./auth.ts";
import type { BindingsCapability, FetchCapability } from "./capabilities.ts";
import { type Env, settings, text } from "./env.ts";
import { cloudVersion, page } from "./inertia.ts";
import { codeTokens, issuerSignIn, issuerToken } from "./session.ts";
import { base64url } from "./token.ts";

/** An access token of the app lasts one hour: the longest that a person whom the issuer cut off
 * can still call /mcp. */
const ACCESS_SECONDS = 3600;
/** A grant, and its refresh token, lasts 30 days from the sign-in. */
const REFRESH_SECONDS = 30 * 24 * 3600;

/** What a grant keeps: the user (the email of the token of the issuer, else its subject), the
 * name of the person and the refresh token of the issuer. */
interface Grant {
  readonly user: string;
  readonly name: string;
  readonly upstream: string;
}

/** The user of the grant of a call of /mcp, from its props (ctx.props). */
export function grantUser(props: unknown): string {
  const user: unknown = Reflect.get(Object(props), "user");
  return typeof user === "string" ? user : "";
}

/** The name of person of the grant of a call of /mcp, from its props (ctx.props). */
export function grantName(props: unknown): string {
  const name: unknown = Reflect.get(Object(props), "name");
  return typeof name === "string" ? name : "";
}

/** What the browser keeps from POST /authorize to /callback. */
interface Pending {
  readonly verifier: string;
}

/** Refreshes the tokens of the issuer before a refresh of a token of the app: the new grant
 * keeps the new refresh token of the issuer. A refusal of the issuer, or a token that is no
 * longer for the app, refuses the refresh (invalid_grant), and the library deletes the grant. */
async function refreshAtIssuer(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  { grantType, props }: TokenExchangeCallbackOptions<Env>,
): Promise<TokenExchangeCallbackResult> {
  // The exchange of a code keeps the grant of the sign-in as it is.
  if (grantType !== GrantType.REFRESH_TOKEN) return {};
  const config = settings(capabilities.bindings);
  const { user, name, upstream }: Grant = props;
  const { status, tokens } = await issuerToken(capabilities, {
    grant_type: "refresh_token",
    refresh_token: upstream,
  });
  if (status >= 500) {
    throw new OAuthError("temporarily_unavailable", {
      description: `${config.issuer} gave ${String(status)}: try again`,
      statusCode: 503,
    });
  }
  const access: unknown = Reflect.get(Object(tokens), "access_token");
  if (status !== 200 || typeof access !== "string" || !(await validToken(capabilities, access))) {
    throw new OAuthError("invalid_grant", { description: `${config.issuer} refused the sign-in: sign in again` });
  }
  const next: unknown = Reflect.get(Object(tokens), "refresh_token");
  const grant: Grant = { user, name, upstream: typeof next === "string" ? next : upstream };
  return { newProps: grant };
}

let built: { readonly origin: string; readonly provider: OAuthProvider<Env> } | null | undefined = null;

/** The OAuth server of the app at `config.app`, with `mcp` as the handler of /mcp and `app` as
 * the handler of every other request. The library gives `app` its helpers as
 * `OAUTH_PROVIDER` of the bindings. */
export function oauthServer(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  handlers: { readonly mcp: ExportedHandlerFetchHandler<Env>; readonly app: ExportedHandlerFetchHandler<Env> },
): OAuthProvider<Env> {
  const config = settings(capabilities.bindings);
  if (built?.origin === config.app.origin) return built.provider;
  const provider = new OAuthProvider<Env>({
    apiRoute: "/mcp",
    apiHandler: { fetch: handlers.mcp },
    defaultHandler: { fetch: handlers.app },
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/token",
    clientRegistrationEndpoint: "/register",
    accessTokenTTL: ACCESS_SECONDS,
    refreshTokenTTL: REFRESH_SECONDS,
    resourceMetadata: { resource: `${config.app.origin}/mcp`, resource_name: "aula-cloud" },
    tokenExchangeCallback: (options) => refreshAtIssuer(capabilities, options),
  });
  built = { origin: config.app.origin, provider };
  return provider;
}

function helpers(capabilities: Capabilities<BindingsCapability>): OAuthHelpers {
  if (capabilities.bindings.OAUTH_PROVIDER == null)
    throw new Error("the request did not come through the OAuth server of the app");
  return capabilities.bindings.OAUTH_PROVIDER;
}

const random = (): string => base64url(crypto.getRandomValues(new Uint8Array(32)));

/** Runs a step of the sign-in of a client. A request that the library refuses goes back to the
 * client when it named a valid redirect URI, else gets a page with the reason. */
async function shown(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error;
    if (error.redirectTo != null) return Response.redirect(error.redirectTo, 302);
    return text(400, `${error.description}: start the sign-in again in the MCP client`);
  }
}

/** The answer of a page of the web app, with the headers of the library (its cookie, and no
 * framing). */
function withHeaders(answer: Response, headers: Headers): Response {
  const merged = new Headers(headers);
  for (const [name, value] of answer.headers) if (name !== "set-cookie") merged.set(name, value);
  return new Response(answer.body, { status: answer.status, headers: merged });
}

/** /authorize: GET shows the consent page; POST takes the answer. Allow sends the browser to the
 * issuer; Deny goes back to the client with access_denied. */
export function authorize(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  request: Request,
): Promise<Response> {
  const oauth = helpers(capabilities);
  return shown(async () => {
    if (request.method === "POST") {
      const form = await request.formData();
      const posted = form.get("handle");
      const handle = typeof posted === "string" ? posted : "";
      if (form.get("decision") !== "allow") {
        const denied = await oauth.denyConsent(request, handle);
        return new Response(null, { status: 302, headers: denied.headers });
      }
      const approved = await oauth.approveConsent(request, handle);
      const pending: Pending = { verifier: random() };
      const { state, headers } = await oauth.beginUpstream(approved.request, {
        data: pending,
        headers: approved.headers,
      });
      headers.set("Location", (await issuerSignIn(capabilities, state, pending.verifier)).href);
      return new Response(null, { status: 302, headers });
    }
    const asked = await oauth.parseAuthRequest(request);
    const details = await oauth.describeConsent(asked);
    const consent = await oauth.beginConsent(asked);
    const props: AuthorizeProps = {
      client: details.clientName,
      redirectHost: details.redirectHost,
      local: details.redirectIsLoopback,
      handle: consent.handle,
    };
    const answer = page(request, cloudVersion(), "Authorize", props);
    return withHeaders(answer, consent.headers);
  });
}

/** /callback of a sign-in of a client: takes the tokens of the code at the issuer, and gives the
 * client a code of the app. */
export function clientCallback(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  request: Request,
  url: URL,
): Promise<Response> {
  const oauth = helpers(capabilities);
  const config = settings(capabilities.bindings);
  return shown(async () => {
    const { request: asked, data, headers } = await oauth.finishUpstream<Pending>(request);
    const code = url.searchParams.get("code");
    if (url.searchParams.get("error") != null || code == null) {
      headers.set(
        "Location",
        authorizationErrorRedirect(asked, "access_denied", `the sign-in at ${config.issuer} failed`),
      );
      return new Response(null, { status: 302, headers });
    }
    const tokens = await codeTokens(capabilities, code, data.verifier);
    if ("refused" in tokens) return tokens.refused;
    if (tokens.refresh == null) {
      return text(
        403,
        `${config.issuer} gave no refresh token (its answer had ${tokens.fields.join(", ")}): turn on the refresh tokens of the client ${config.clientId}`,
      );
    }
    const claims = decodeJwt(tokens.access);
    const email = claims["email"];
    const user = typeof email === "string" && email !== "" ? email : (claims.sub ?? "");
    const person = [claims["name"], claims["preferred_username"]].find(
      (one): one is string => typeof one === "string" && one !== "",
    );
    const grant: Grant = { user, name: person ?? user, upstream: tokens.refresh };
    const { redirectTo } = await oauth.completeAuthorization({
      request: asked,
      userId: claims.sub ?? "",
      metadata: { user },
      scope: asked.scope,
      props: grant,
    });
    headers.set("Location", redirectTo);
    return new Response(null, { status: 302, headers });
  });
}
