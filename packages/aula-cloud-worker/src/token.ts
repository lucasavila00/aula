// Signed tokens of the app: a JSON payload in base64url and its HMAC-SHA256 with the app's
// client secret. The `kind` of the payload keeps the uses apart: a media grant and a media
// cookie (media-auth.ts) never stand for one another.

import { parseJson } from "aula-engine/errors";

const encoder = new TextEncoder();

/** `bytes` in base64url, with no padding. */
export function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(value: string): Uint8Array | null | undefined {
  if (!/^[A-Za-z0-9_-]*$/.test(value) || value.length % 4 === 1) return null;
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

const hmacKey = (secret: string): Promise<CryptoKey> =>
  crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

/** A token of `claims`, signed with the app's secret. */
export async function signToken(secret: string, claims: object): Promise<string> {
  const payload = base64url(encoder.encode(JSON.stringify(claims)));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(payload));
  return `${payload}.${base64url(new Uint8Array(signature))}`;
}

/** The claims of a token that this app signed, or null when it is not one of this app. */
export async function readToken(secret: string, token: string): Promise<object | null | undefined> {
  const [payload, signature, ...rest] = token.split(".");
  const bytes = fromBase64url(signature ?? "");
  const json = fromBase64url(payload ?? "");
  if (payload == null || payload === "" || bytes == null || json == null || rest.length > 0) return null;
  const valid = await crypto.subtle.verify("HMAC", await hmacKey(secret), bytes, encoder.encode(payload));
  if (!valid) return null;
  // The app signed it, so it is the JSON that signToken wrote.
  const claims = parseJson(new TextDecoder().decode(json));
  if (claims._tag === "Left") return null;
  return typeof claims.right === "object" && claims.right != null ? claims.right : null;
}
