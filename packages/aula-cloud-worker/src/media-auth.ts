// The media origin's sign-in (ADR 25, #1996). The app's session cookie is for the app's origin and
// does not reach the media origin. After the app checks the session of a link, it gives the page of
// the video a frame URL with a single-use grant for one site. The grant and the media cookie carry
// the signed-in user as a `user` claim: the top bar of the page shows it. The media origin trades
// the grant once for its own cookie, scoped to /s/<site>/, and redirects to the same URL without
// the grant.
//
// A media request with no valid grant or cookie is refused with 403 before the site is read. A
// request that names a used or unknown grant is refused with 403 too.
//
// The card of show in a chat (an opaque origin, with no cookie) gets a card URL from the tool
// watch: the signed token is in the path, `/card/<token>/s/<site>/`, so that each relative URL of
// the site carries it. It works for one site for one hour, and more than once.

import type { Capabilities } from "@beff/diy";
import type { WallClockCapability } from "./capabilities.ts";
import { type Settings, text } from "./env.ts";
import { cookie } from "./session.ts";
import { base64url, readToken, signToken } from "./token.ts";

/** The cookie of the media origin: one site, by its path. */
const MEDIA_COOKIE = "aula-media";
/** The query parameter of the redirect from the app to the media origin. */
const GRANT_PARAM = "grant";
/** How long the signed grant in a link works: enough to load the page at the media origin. */
const GRANT_SECONDS = 60;
/** How long the cookie of the media origin keeps one site open: one hour. */
const COOKIE_SECONDS = 3600;
/** How long the token of a card URL works: one hour. */
const CARD_SECONDS = 3600;
/** The KV prefix of a grant id that has not been traded yet. */
const GRANT_KEY = "media-grant:";

/** The KV operations of the grants: OAUTH_KV in the Worker, a fake in the tests. */
export interface GrantStore {
  put(
    key: string,
    value: string,
    options?: { readonly expirationTtl?: number | null | undefined } | null | undefined,
  ): Promise<unknown>;
  get(key: string): Promise<string | null | undefined>;
  delete(key: string): Promise<unknown>;
}

const seconds = (capabilities: Capabilities<WallClockCapability>): number =>
  Math.floor(capabilities.clock.wall() / 1000);
const userOf = (user: string | null | undefined): string | null | undefined =>
  user == null || user === "" ? null : user;
const grantKey = (id: string): string => `${GRANT_KEY}${id}`;
const randomId = (): string => base64url(crypto.getRandomValues(new Uint8Array(18)));

/** The URL of a site on the media origin, with a single-use grant for the signed-in user. */
export async function mediaUrl(
  capabilities: Capabilities<WallClockCapability>,
  grants: GrantStore,
  config: Settings,
  site: string,
  path: string,
  user?: string | null | undefined,
): Promise<string> {
  const base = `${config.media.origin}/s/${site}/${path}`;
  const id = randomId();
  await grants.put(grantKey(id), "1", { expirationTtl: GRANT_SECONDS });
  const grant = await signToken(config.clientSecret, {
    kind: "media-grant",
    site,
    user: userOf(user),
    id,
    exp: seconds(capabilities) + GRANT_SECONDS,
  });
  return `${base}?${GRANT_PARAM}=${encodeURIComponent(grant)}`;
}

/** The claims of a signed media token of `kind`, for `site`, and not expired: its user claim
 * (null when the token has none) and the grant id (null when it has none), or null when the token
 * is not valid. */
async function validMediaToken(
  capabilities: Capabilities<WallClockCapability>,
  token: string,
  config: Settings,
  kind: "media-grant" | "media-session" | "media-card",
  site: string,
): Promise<{ readonly user: string | null | undefined; readonly id: string | null | undefined } | null | undefined> {
  const claims = await readToken(config.clientSecret, token);
  if (claims == null) return null;
  const exp = Reflect.get(claims, "exp");
  if (
    Reflect.get(claims, "kind") !== kind ||
    Reflect.get(claims, "site") !== site ||
    typeof exp !== "number" ||
    exp * 1000 <= capabilities.clock.wall()
  ) {
    return null;
  }
  const user = Reflect.get(claims, "user");
  const id = Reflect.get(claims, "id");
  return {
    user: typeof user === "string" && user !== "" ? user : null,
    id: typeof id === "string" && id !== "" ? id : null,
  };
}

/** The card URL of `path` of a site: the token of one hour for that site is in the path. */
export async function cardUrl(
  capabilities: Capabilities<WallClockCapability>,
  config: Settings,
  site: string,
  path: string,
): Promise<string> {
  const exp = seconds(capabilities) + CARD_SECONDS;
  const token = await signToken(config.clientSecret, { kind: "media-card", site, exp });
  return `${config.media.origin}/card/${token}/s/${site}/${path}`;
}

/** Whether `token` is a card token of `site` that has not expired. */
export const validCardToken = async (
  capabilities: Capabilities<WallClockCapability>,
  token: string,
  config: Settings,
  site: string,
): Promise<boolean> => (await validMediaToken(capabilities, token, config, "media-card", site)) != null;

/** The Set-Cookie header of a new media session for `site`, with the `user` claim. */
async function mediaCookie(
  capabilities: Capabilities<WallClockCapability>,
  config: Settings,
  site: string,
  user: string | null | undefined,
): Promise<string> {
  const token = await signToken(config.clientSecret, {
    kind: "media-session",
    site,
    user: userOf(user),
    exp: seconds(capabilities) + COOKIE_SECONDS,
  });
  // A video page frames the media origin from the app origin: a third-party iframe needs
  // SameSite=None and a partitioned cookie (CHIPS). Both need Secure; browsers accept them on
  // HTTPS, and on the loopback origins of dev.
  return `${MEDIA_COOKIE}=${token}; Path=/s/${site}/; Max-Age=${String(COOKIE_SECONDS)}; HttpOnly; SameSite=None; Secure; Partitioned`;
}

/** The redirect that trades a grant for the site's cookie: the same URL without the grant. The
 * app's page has COEP require-corp and frames the media origin, so the redirect carries
 * Cross-Origin-Resource-Policy: cross-origin or the browser blocks the frame navigation. */
export function mediaRedirect(redirect: string, setCookie: string | null | undefined): Response {
  const headers = new Headers({ Location: redirect, "Cross-Origin-Resource-Policy": "cross-origin" });
  if (setCookie != null) headers.append("Set-Cookie", setCookie);
  return new Response(null, { status: 302, headers });
}

/** What the media origin may do with a request: refuse it with 403, or serve it with the user of
 * the request (null when the token has no user), set the cookie of a valid grant, and redirect to
 * the same URL without the grant. */
export type MediaAccess =
  | { readonly denied: Response }
  | {
      readonly user: string | null | undefined;
      readonly setCookie: string | null | undefined;
      readonly redirect: string | null | undefined;
    };

/** Checks the sign-in of a media request before the site is read, so a request with no grant or
 * cookie learns nothing of the site. A grant trades once: its id is deleted from KV, and the
 * answer redirects to the same URL without it. */
export async function authorizeMedia(
  capabilities: Capabilities<WallClockCapability>,
  grants: GrantStore,
  request: Request,
  url: URL,
  config: Settings,
  site: string,
): Promise<MediaAccess> {
  const grant = url.searchParams.get(GRANT_PARAM);
  if (grant != null && grant !== "") {
    const granted = await validMediaToken(capabilities, grant, config, "media-grant", site);
    if (granted == null || granted.id == null || (await grants.get(grantKey(granted.id))) == null) {
      return { denied: text(403, "sign in to watch this video") };
    }
    await grants.delete(grantKey(granted.id));
    const clean = new URL(url);
    clean.searchParams.delete(GRANT_PARAM);
    return {
      user: granted.user,
      setCookie: await mediaCookie(capabilities, config, site, granted.user),
      redirect: `${clean.pathname}${clean.search}`,
    };
  }
  const existing = cookie(request, MEDIA_COOKIE);
  if (existing != null && existing !== "") {
    const session = await validMediaToken(capabilities, existing, config, "media-session", site);
    if (session != null) return { user: session.user, setCookie: null, redirect: null };
  }
  return { denied: text(403, "sign in to watch this video") };
}
