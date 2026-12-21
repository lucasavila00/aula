// The routes of the git views between the web app and the Worker. They are the routes of
// @cloudflare/artifacts, but one has another name: the library reads the commits of a ref at
// `/log?ref=`, which EasyPrivacy blocks as a tracker, so the web app reads them at `/commits`.

/** Where the Worker serves the git views. */
export const ARTIFACTS_API = "/api/artifacts";

/** The route `name` of a repository, at the start of a URL without its origin. A repository, a ref
 * or a file can have the same name: only the segment after the repository is the route. */
const routeOf = (name: string): RegExp =>
  new RegExp(`^(${ARTIFACTS_API}/namespaces/[^/]+/repos/[^/]+)/${name}(?=\\?|$)`);
const LOG = routeOf("log");
const COMMITS = routeOf("commits");

/** The URL that the web app sends for a URL of the library, both without the origin. */
export const appArtifactsUrl = (url: string): string => url.replace(LOG, "$1/commits");

/** The path of the library for a path that the web app sent, or null for the path of the library
 * that the app does not have. */
export const libraryArtifactsPath = (pathname: string): string | null | undefined =>
  LOG.test(pathname) ? null : pathname.replace(COMMITS, "$1/log");
