// The token check of the app: an OIDC access token of the issuer, for the app: its audience is
// the URL of the app or the client of the web app, or its `client_id` claim (RFC 9068) is the
// client of the web app. Cloudflare Access for SaaS sets `aud` to the redirect URI of the sign-in
// and gives the client in `client_id`.
// The web app reads it from its session cookie (session.ts). The OAuth server of the MCP clients
// (oauth.ts) checks the token of each sign-in and of each refresh at the issuer with it.

import type { Capabilities } from "@beff/diy";
import { createRemoteJWKSet, errors, jwtVerify } from "jose";

import type { BindingsCapability, FetchCapability } from "./capabilities.ts";
import { settings } from "./env.ts";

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
export async function discovery(capabilities: Capabilities<FetchCapability | BindingsCapability>): Promise<Issuer> {
  const issuer = settings(capabilities.bindings).issuer;
  if (discovered?.issuer === issuer) return discovered.value;
  const answer = await capabilities.http(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`);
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
export async function validToken(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  token: string,
): Promise<boolean> {
  const config = settings(capabilities.bindings);
  const { keys } = await discovery(capabilities);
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
