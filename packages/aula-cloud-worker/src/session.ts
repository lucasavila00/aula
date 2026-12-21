// The sign-in of the web app: OIDC's authorization code flow with PKCE, at the issuer of
// OIDC_ISSUER, with the client OIDC_CLIENT_ID and its secret OIDC_CLIENT_SECRET. /login sends the browser to the issuer, and
// /callback takes a token for the code. The session cookie holds that access token: each request
// checks it with the code of the MCP server (auth.ts), and the session ends with the token.

import type { Capabilities } from "@beff/diy";
import { decodeJwt } from "jose";

import { discovery, validToken } from "./auth.ts";
import type { BindingsCapability, FetchCapability } from "./capabilities.ts";
import { settings, text } from "./env.ts";
import { base64url } from "./token.ts";

const SESSION = "aula-session";
/** The state of a sign-in, from /login to /callback. */
const LOGIN = "aula-login";
const LOGIN_SECONDS = 600;

const encoder = new TextEncoder();

const random = (): string => base64url(crypto.getRandomValues(new Uint8Array(32)));

/** The value of the cookie `name` of the request, or null. */
export function cookie(request: Request, name: string): string | null | undefined {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return null;
}

const setCookie = (
  capabilities: Capabilities<BindingsCapability>,
  name: string,
  value: string,
  path: string,
  seconds: number,
): string =>
  `${name}=${value}; Path=${path}; Max-Age=${String(seconds)}; HttpOnly; SameSite=Lax${settings(capabilities.bindings).app.protocol === "https:" ? "; Secure" : ""}`;

/** Whether the browser has a session: a valid token of the issuer for the app. */
async function hasSession(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  request: Request,
): Promise<boolean> {
  const token = cookie(request, SESSION);
  return token != null && token !== "" && validToken(capabilities, token);
}

/** The level of a request: a session is a writer; with no session it gives null, which sends the
 * browser to /login. Pass null for a request that has no app session (the media origin, which has
 * its own cookie). */
export async function levelOf(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  request: Request | null | undefined,
): Promise<"writer" | null | undefined> {
  if (request != null && (await hasSession(capabilities, request))) return "writer";
  return null;
}

/** The user of the session that levelOf checked: the email of the token of the issuer, else its
 * subject. It is the key of the person's preferences. */
export function sessionUser(request: Request): string {
  const claims = decodeJwt(cookie(request, SESSION) ?? "");
  const name = [claims["email"], claims.sub].find((one) => typeof one === "string" && one !== "");
  return typeof name === "string" ? name : "";
}

/** The email of the signed-in user, from the token of the session that levelOf checked, or null. */
export function sessionEmail(request: Request): string | null | undefined {
  const claims = decodeJwt(cookie(request, SESSION) ?? "");
  const email = claims["email"];
  return typeof email === "string" && email !== "" ? email : null;
}

/** Sign out: the cookie that ends the session, and the URL of the sign-out of the issuer, which
 * comes back to the app. With an issuer that has no sign-out, the URL is /signed-out: the app
 * would sign the browser in again at once. */
export async function logout(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
): Promise<{ readonly url: string; readonly cookie: string }> {
  const config = settings(capabilities.bindings);
  const { logout: end } = await discovery(capabilities);
  let url = "/signed-out";
  if (end != null) {
    const target = new URL(end);
    target.searchParams.set("client_id", config.clientId);
    target.searchParams.set("post_logout_redirect_uri", `${config.app.origin}/`);
    url = target.href;
  }
  return { url, cookie: setCookie(capabilities, SESSION, "", "/", 0) };
}

/** Only app paths can be return destinations. Serialize the query so a value cannot add a cookie attribute. */
const backTo = (next: string | null | undefined): string => {
  if (next == null) return "/";
  const at = next.indexOf("?");
  const path = at < 0 ? next : next.slice(0, at);
  if (!/^\/(?!\/)[A-Za-z0-9/_.~@%+-]*$/.test(path)) return "/";
  if (at < 0) return path;
  const query = new URLSearchParams(next.slice(at + 1)).toString();
  return query === "" ? path : `${path}?${query}`;
};

/** The URL of the sign-in at the issuer, for the client of the app, with `state` and the PKCE
 * challenge of `verifier`. The web app (/login) and the OAuth server of the MCP clients (oauth.ts)
 * sign in with it; both come back to /callback. */
export async function issuerSignIn(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  state: string,
  verifier: string,
): Promise<URL> {
  const config = settings(capabilities.bindings);
  const { authorization } = await discovery(capabilities);
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(verifier))));
  const target = new URL(authorization);
  for (const [name, value] of [
    ["response_type", "code"],
    ["client_id", config.clientId],
    ["redirect_uri", `${config.app.origin}/callback`],
    // offline_access: Cloudflare Access gives a refresh token only for this scope.
    ["scope", "openid offline_access"],
    ["state", state],
    ["code_challenge", challenge],
    ["code_challenge_method", "S256"],
  ] as const) {
    target.searchParams.set(name, value);
  }
  return target;
}

/** A request to the token endpoint of the issuer, as the client of the app: its answer as JSON. */
export async function issuerToken(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  grant: Record<string, string>,
): Promise<{ readonly status: number; readonly tokens: unknown }> {
  const config = settings(capabilities.bindings);
  const { token } = await discovery(capabilities);
  const answer = await capabilities.http(token, {
    method: "POST",
    body: new URLSearchParams({ ...grant, client_id: config.clientId, client_secret: config.clientSecret }),
  });
  return { status: answer.status, tokens: answer.status < 500 ? await answer.json() : null };
}

/** The tokens of the code of a sign-in at the issuer: its access token, checked as a token of the
 * issuer for the app, with its lifetime and the refresh token; or the page of the refusal. */
export async function codeTokens(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  code: string,
  verifier: string,
): Promise<
  | {
      readonly access: string;
      readonly seconds: number;
      readonly refresh: string | null | undefined;
      /** The names of the fields of the answer of the issuer: an error without a refresh token
       * shows them. */
      readonly fields: readonly string[];
    }
  | { readonly refused: Response }
> {
  const config = settings(capabilities.bindings);
  const { status, tokens } = await issuerToken(capabilities, {
    grant_type: "authorization_code",
    code,
    redirect_uri: `${config.app.origin}/callback`,
    code_verifier: verifier,
  });
  const access: unknown = Reflect.get(Object(tokens), "access_token");
  if (status !== 200 || typeof access !== "string") {
    return { refused: text(403, `the issuer gave no token for the code (${String(status)})`) };
  }
  if (!(await validToken(capabilities, access))) {
    return {
      refused: text(
        403,
        `the token of ${config.issuer} is not for ${config.app.origin}: give the client ${config.clientId} this audience`,
      ),
    };
  }
  const refresh: unknown = Reflect.get(Object(tokens), "refresh_token");
  return {
    access,
    seconds: Number(Reflect.get(Object(tokens), "expires_in") ?? 300),
    refresh: typeof refresh === "string" ? refresh : null,
    fields: Object.keys(Object(tokens)),
  };
}

/** /login?next=<path>: sends the browser to the issuer. */
export async function login(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  url: URL,
): Promise<Response> {
  const state = random();
  const verifier = random();
  const target = await issuerSignIn(capabilities, state, verifier);
  // state and verifier are base64url: they have no ".".
  const pending = `${state}.${verifier}.${backTo(url.searchParams.get("next"))}`;
  return new Response(null, {
    status: 302,
    headers: {
      Location: target.href,
      "Set-Cookie": setCookie(capabilities, LOGIN, pending, "/callback", LOGIN_SECONDS),
    },
  });
}

/** Whether the request of /callback ends a sign-in of the web app: the state of its cookie. Else
 * it ends a sign-in of an MCP client (oauth.ts). */
export const webSignIn = (request: Request, url: URL): boolean => {
  const state = (cookie(request, LOGIN) ?? "").split(".")[0];
  return state != null && state !== "" && state === url.searchParams.get("state");
};

/** /callback?code=…&state=…: takes the token of the code, and starts the session. */
export async function callback(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  request: Request,
  url: URL,
): Promise<Response> {
  const config = settings(capabilities.bindings);
  const error = url.searchParams.get("error");
  if (error != null) return text(403, `the sign-in at ${config.issuer} failed: ${error}`);
  const [state, verifier, ...next] = (cookie(request, LOGIN) ?? "").split(".");
  const code = url.searchParams.get("code");
  if (state == null || state === "" || verifier == null || state !== url.searchParams.get("state")) {
    return text(400, "this sign-in did not start here: open the app again");
  }
  if (code == null) return text(400, "the issuer gave no code");
  const tokens = await codeTokens(capabilities, code, verifier);
  if ("refused" in tokens) return tokens.refused;
  const { access, seconds } = tokens;
  const headers = new Headers({ Location: backTo(next.join(".")) });
  headers.append("Set-Cookie", setCookie(capabilities, SESSION, access, "/", seconds));
  headers.append("Set-Cookie", setCookie(capabilities, LOGIN, "", "/callback", 0));
  return new Response(null, { status: 302, headers });
}

/** /signed-out: the page after a sign-out at an issuer that has no sign-out of its own. */
export const signedOut = (capabilities: Capabilities<BindingsCapability>): Response =>
  text(200, `You signed out of aula-cloud. To sign in again, open ${settings(capabilities.bindings).app.origin}/`);
