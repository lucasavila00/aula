// The media origin's sign-in on a private install (ADR 25, #1996). The app's session cookie is
// for the app's origin and does not reach the media origin. After the app checks the session of a
// link, it sends the browser to the media origin with a short-lived signed grant for one site.
// The media origin trades the grant for its own cookie, scoped to /s/<site>/, and serves the files
// only with that cookie. On a public install the media origin needs no sign-in.

import { type Settings, text } from "./env.ts";
import { cookie, levelOf } from "./session.ts";
import { readToken, signToken } from "./token.ts";

/** The cookie of the media origin: one site, by its path. */
const MEDIA_COOKIE = "aula-media";
/** The query parameter of the redirect from the app to the media origin. */
const GRANT_PARAM = "grant";
/** How long the signed grant in a link works: enough to load the page at the media origin. */
const GRANT_SECONDS = 60;
/** How long the cookie of the media origin keeps one site open: one hour, as the upload URL. */
const COOKIE_SECONDS = 3600;

const seconds = (): number => Math.floor(Date.now() / 1000);

/** The URL of a site on the media origin: with a short-lived grant on a private install, and
 * without one on a public install. */
export async function mediaUrl(config: Settings, site: string, path: string): Promise<string> {
  const base = `${config.media.origin}/s/${site}/${path}`;
  if ((await levelOf(null, config)) != null) return base;
  const grant = await signToken(config.secret, { kind: "media-grant", site, exp: seconds() + GRANT_SECONDS });
  return `${base}?${GRANT_PARAM}=${encodeURIComponent(grant)}`;
}

/** Whether `token` is a signed token of this app of `kind`, for `site`, and not expired. */
async function validMediaToken(
  token: string,
  config: Settings,
  kind: "media-grant" | "media-session",
  site: string,
): Promise<boolean> {
  const claims = await readToken(config.secret, token);
  if (claims == null) return false;
  const exp = Reflect.get(claims, "exp");
  return (
    Reflect.get(claims, "kind") === kind &&
    Reflect.get(claims, "site") === site &&
    typeof exp === "number" &&
    exp * 1000 > Date.now()
  );
}

/** The Set-Cookie header of a new media session for `site`. */
async function mediaCookie(config: Settings, site: string): Promise<string> {
  const token = await signToken(config.secret, {
    kind: "media-session",
    site,
    exp: seconds() + COOKIE_SECONDS,
  });
  // The branch page frames the media origin from the app origin: a third-party iframe does not
  // send a SameSite=Lax cookie. SameSite=None needs Secure; browsers accept it on HTTPS, and on
  // the loopback origins of dev.
  return `${MEDIA_COOKIE}=${token}; Path=/s/${site}/; Max-Age=${String(COOKIE_SECONDS)}; HttpOnly; SameSite=None; Secure`;
}

/** What the media origin may do with a private request: refuse it with 403, or serve it and set
 * the cookie of a valid grant (null when the request already has the site's cookie). */
export type MediaAccess = { readonly denied: Response } | { readonly setCookie: string | null | undefined };

/** Checks the sign-in of a media request before the site is read, so a request with no grant or
 * cookie learns nothing of the site. */
export async function authorizeMedia(request: Request, url: URL, config: Settings, site: string): Promise<MediaAccess> {
  const existing = cookie(request, MEDIA_COOKIE);
  if (existing != null && existing !== "" && (await validMediaToken(existing, config, "media-session", site))) {
    return { setCookie: null };
  }
  const grant = url.searchParams.get(GRANT_PARAM);
  if (grant != null && grant !== "" && (await validMediaToken(grant, config, "media-grant", site))) {
    return { setCookie: await mediaCookie(config, site) };
  }
  return { denied: text(403, "sign in to watch this video") };
}
