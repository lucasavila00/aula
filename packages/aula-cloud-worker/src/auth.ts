// The token check of the MCP server: an OIDC access token of the issuer, for the app (its
// audience).

import { createRemoteJWKSet, errors, jwtVerify } from "jose";

import type { Settings } from "./env.ts";

type KeySet = ReturnType<typeof createRemoteJWKSet>;

let keySet: { issuer: string; keys: KeySet } | null | undefined = null;

/** The keys of the issuer, from its OIDC discovery. */
async function issuerKeys(issuer: string): Promise<KeySet> {
  if (keySet?.issuer === issuer) return keySet.keys;
  const answer = await fetch(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`);
  if (!answer.ok) throw new Error(`the issuer ${issuer} gave ${String(answer.status)} for its OIDC discovery`);
  const jwks: unknown = Reflect.get(Object(await answer.json()), "jwks_uri");
  if (typeof jwks !== "string") throw new Error(`the OIDC discovery of ${issuer} has no jwks_uri`);
  keySet = { issuer, keys: createRemoteJWKSet(new URL(jwks)) };
  return keySet.keys;
}

/** Whether the request has a valid token of the issuer for the app. */
export async function signedIn(request: Request, config: Settings): Promise<boolean> {
  const bearer = /^Bearer (.+)$/.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (bearer == null) return false;
  const keys = await issuerKeys(config.issuer);
  try {
    await jwtVerify(bearer, keys, { issuer: config.issuer, audience: config.app.origin });
    return true;
  } catch (error) {
    if (error instanceof errors.JOSEError) return false;
    throw error;
  }
}

export function unauthorized(config: Settings): Response {
  return new Response(`the MCP server needs a token of ${config.issuer} for ${config.app.origin}\n`, {
    status: 401,
    headers: {
      "WWW-Authenticate": `Bearer resource_metadata="${config.app.origin}/.well-known/oauth-protected-resource"`,
    },
  });
}
