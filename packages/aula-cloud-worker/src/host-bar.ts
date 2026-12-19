// The top bar that a video page of the media origin draws: the description of the site as the
// player's `TopBarData`. The media origin serves it at /s/<id>/aula-host.json, after the media
// sign-in check, and writes the meta element that names it into each HTML page of the site. A
// person who opens a video link can go back to the app, to the build and to its deployment.
//
// The trail has only the pages that its visitor can open (ADR 25): a reader sees the repository
// and, when the build was published, the deployment; a signed-in member also sees the branch and
// the build. All links are absolute URLs of the app origin.

import type { TopBarData } from "aula-ui/data";

import type { Env, Settings } from "./env.ts";
import { developerModeOf } from "./preferences.ts";
import { buildOfSite, deploymentOfBuild } from "./records.ts";

/** The file name of the description on the media origin: the site cannot have a file of this name. */
export const HOST_BAR_FILE = "aula-host.json";

/** The path of the description of `site` on the media origin. */
export const hostBarPath = (site: string): string => `/s/${site}/${HOST_BAR_FILE}`;

/** The path of a branch: each segment encoded, the `/` kept. */
const branchPath = (branch: string): string =>
  branch
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");

const shortCommit = (commit: string): string => commit.slice(0, 7);

/** The description of the top bar of the site `site`, for the signed-in user `user` (null: a
 * reader, or a visitor with no session on a public install). */
export async function hostBar(
  env: Env,
  config: Settings,
  site: string,
  user: string | null | undefined,
): Promise<TopBarData> {
  const app = config.app.origin;
  const signedIn = user != null && user !== "";
  const name = signedIn ? user : null;
  const email = user != null && user !== "" && user.includes("@") ? user : null;
  const developerMode = user != null && user !== "" ? await developerModeOf(env.DB, user) : false;
  const build = await buildOfSite(env.DB, site);
  if (build == null) {
    return {
      name: "aula-cloud",
      home: `${app}/`,
      trail: [],
      user: name,
      email,
      developerMode,
      signIn: signedIn ? null : `${app}/login?next=${encodeURIComponent(`${app}/v/${site}/`)}`,
    };
  }
  const trail: { label: string; href: string }[] = [
    { label: build.repository, href: `${app}/repositories/${encodeURIComponent(build.repository)}` },
  ];
  const deployment = await deploymentOfBuild(env.DB, build.id);
  if (deployment != null) {
    trail.push({ label: "published", href: `${app}/deployments/${String(deployment.id)}` });
  }
  if (signedIn) {
    if (deployment == null) {
      trail.push({
        label: build.branch,
        href: `${app}/repositories/${encodeURIComponent(build.repository)}/branches/${branchPath(build.branch)}`,
      });
    }
    trail.push({ label: shortCommit(build.commit), href: `${app}/builds/${build.id}` });
  }
  return {
    name: "aula-cloud",
    home: `${app}/`,
    trail,
    user: name,
    email,
    developerMode,
    signIn: signedIn ? null : `${app}/login?next=${encodeURIComponent(`${app}/builds/${build.id}`)}`,
  };
}
