// The token check of the app: an OIDC access token of the issuer, for the app: its audience is
// the URL of the app or the client of the web app, or its `client_id` claim (RFC 9068) is the
// client of the web app. Cloudflare Access for SaaS sets `aud` to the redirect URI of the sign-in
// and gives the client in `client_id`.
// The MCP server reads it from the Authorization header; the web app from its session cookie
// (session.ts).

import { createRemoteJWKSet, decodeJwt, errors, jwtVerify } from "jose";

import type { Settings } from "./env.ts";

type KeySet = ReturnType<typeof createRemoteJWKSet>;

/** What the app reads of the OIDC discovery of the issuer. */
interface Issuer {
  readonly keys: KeySet;
  /** Where the browser signs in. */
  readonly authorization: string;
  /** Where the app takes a token for the code of a sign-in. */
  readonly token: string;
  /** Where the browser signs out, when the issuer has it (end_session_endpoint). */
  readonly logout: string | null | undefined;
}

let discovered: { issuer: string; value: Issuer } | null | undefined = null;

/** The keys and the endpoints of the issuer, from its OIDC discovery. */
export async function discovery(issuer: string): Promise<Issuer> {
  if (discovered?.issuer === issuer) return discovered.value;
  const answer = await fetch(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`);
  if (!answer.ok) throw new Error(`the issuer ${issuer} gave ${String(answer.status)} for its OIDC discovery`);
  const json: unknown = await answer.json();
  const field = (name: string): string => {
    const value: unknown = Reflect.get(Object(json), name);
    if (typeof value !== "string") throw new Error(`the OIDC discovery of ${issuer} has no ${name}`);
    return value;
  };
  const logout: unknown = Reflect.get(Object(json), "end_session_endpoint");
  const value = {
    keys: createRemoteJWKSet(new URL(field("jwks_uri"))),
    authorization: field("authorization_endpoint"),
    token: field("token_endpoint"),
    logout: typeof logout === "string" ? logout : null,
  };
  discovered = { issuer, value };
  return value;
}

/** Whether `token` is a valid access token of the issuer for the app: its audience is APP_URL or
 * OIDC_CLIENT_ID, or its `client_id` claim is OIDC_CLIENT_ID. */
export async function validToken(token: string, config: Settings): Promise<boolean> {
  const { keys } = await discovery(config.issuer);
  try {
    const { payload } = await jwtVerify(token, keys, { issuer: config.issuer });
    const audience = typeof payload.aud === "string" ? [payload.aud] : (payload.aud ?? []);
    return (
      payload["client_id"] === config.clientId ||
      audience.some((value) => value === config.app.origin || value === config.clientId)
    );
  } catch (error) {
    if (error instanceof errors.JOSEError) return false;
    throw error;
  }
}

/** The bearer token of a request, or null. */
const bearerOf = (request: Request): string | null | undefined =>
  /^Bearer (.+)$/.exec(request.headers.get("Authorization") ?? "")?.[1];

/** Whether the request has a valid token of the issuer for the app. */
export async function signedIn(request: Request, config: Settings): Promise<boolean> {
  const bearer = bearerOf(request);
  return bearer != null && validToken(bearer, config);
}

/** The name of the user of an MCP token: its email, else its subject. Call it after signedIn. */
export function tokenUser(request: Request): string {
  const claims = decodeJwt(bearerOf(request) ?? "");
  const email = claims["email"];
  if (typeof email === "string" && email !== "") return email;
  const subject = claims.sub;
  return typeof subject === "string" ? subject : "";
}

export function unauthorized(config: Settings): Response {
  return new Response(`the MCP server needs a token of ${config.issuer} for ${config.app.origin}\n`, {
    status: 401,
    headers: {
      "WWW-Authenticate": `Bearer resource_metadata="${config.app.origin}/.well-known/oauth-protected-resource"`,
    },
  });
}
