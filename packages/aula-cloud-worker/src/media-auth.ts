// The media origin's sign-in (ADR 25, #1996). The app's session cookie is for the app's origin and
// does not reach the media origin. After the app checks the session of a link, it sends the browser
// to the media origin with a short-lived signed grant for one site. The grant and the media cookie
// carry the signed-in user as a `user` claim: the top bar of the page shows it. The media origin
// trades the grant for its own cookie, scoped to /s/<site>/, and serves the files only with that
// cookie.
//
// A media request with no valid grant or cookie is refused with 403 before the site is read.

import { type Settings, text } from "./env.ts";
import { cookie } from "./session.ts";
import { readToken, signToken } from "./token.ts";

/** The cookie of the media origin: one site, by its path. */
const MEDIA_COOKIE = "aula-media";
/** The query parameter of the redirect from the app to the media origin. */
const GRANT_PARAM = "grant";
/** How long the signed grant in a link works: enough to load the page at the media origin. */
const GRANT_SECONDS = 60;
/** How long the cookie of the media origin keeps one site open: one hour. */
const COOKIE_SECONDS = 3600;

const seconds = (): number => Math.floor(Date.now() / 1000);
const userOf = (user: string | null | undefined): string | null | undefined =>
  user == null || user === "" ? null : user;

/** The URL of a site on the media origin, with a short-lived grant for the signed-in user. */
export async function mediaUrl(
  config: Settings,
  site: string,
  path: string,
  user?: string | null | undefined,
): Promise<string> {
  const base = `${config.media.origin}/s/${site}/${path}`;
  const grant = await signToken(config.clientSecret, {
    kind: "media-grant",
    site,
    user: userOf(user),
    exp: seconds() + GRANT_SECONDS,
  });
  return `${base}?${GRANT_PARAM}=${encodeURIComponent(grant)}`;
}

/** The claims of a signed media token of `kind`, for `site`, and not expired: its user claim
 * (null when the token has none), or null when the token is not valid. */
async function validMediaToken(
  token: string,
  config: Settings,
  kind: "media-grant" | "media-session",
  site: string,
): Promise<{ readonly user: string | null | undefined } | null | undefined> {
  const claims = await readToken(config.clientSecret, token);
  if (claims == null) return null;
  const exp = Reflect.get(claims, "exp");
  if (
    Reflect.get(claims, "kind") !== kind ||
    Reflect.get(claims, "site") !== site ||
    typeof exp !== "number" ||
    exp * 1000 <= Date.now()
  ) {
    return null;
  }
  const user = Reflect.get(claims, "user");
  return { user: typeof user === "string" && user !== "" ? user : null };
}

/** The Set-Cookie header of a new media session for `site`, with the `user` claim. */
async function mediaCookie(config: Settings, site: string, user: string | null | undefined): Promise<string> {
  const token = await signToken(config.clientSecret, {
    kind: "media-session",
    site,
    user: userOf(user),
    exp: seconds() + COOKIE_SECONDS,
  });
  // The branch page frames the media origin from the app origin: a third-party iframe does not
  // send a SameSite=Lax cookie. SameSite=None needs Secure; browsers accept it on HTTPS, and on
  // the loopback origins of dev.
  return `${MEDIA_COOKIE}=${token}; Path=/s/${site}/; Max-Age=${String(COOKIE_SECONDS)}; HttpOnly; SameSite=None; Secure`;
}

/** What the media origin may do with a request: refuse it with 403, or serve it with the user of
 * the request (null when the token has no user) and set the cookie of a valid grant (null when the
 * request already has the site's cookie, or no grant came). */
export type MediaAccess =
  | { readonly denied: Response }
  | { readonly user: string | null | undefined; readonly setCookie: string | null | undefined };

/** Checks the sign-in of a media request before the site is read, so a request with no grant or
 * cookie learns nothing of the site. */
export async function authorizeMedia(request: Request, url: URL, config: Settings, site: string): Promise<MediaAccess> {
  const existing = cookie(request, MEDIA_COOKIE);
  if (existing != null && existing !== "") {
    const session = await validMediaToken(existing, config, "media-session", site);
    if (session != null) return { user: session.user, setCookie: null };
  }
  const grant = url.searchParams.get(GRANT_PARAM);
  if (grant != null && grant !== "") {
    const granted = await validMediaToken(grant, config, "media-grant", site);
    if (granted != null) {
      return { user: granted.user, setCookie: await mediaCookie(config, site, granted.user) };
    }
  }
  return { denied: text(403, "sign in to watch this video") };
}
