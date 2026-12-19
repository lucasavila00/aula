// The top bar that a video page of the media origin draws: the description of the site as the
// player's `TopBarData`. The media origin serves it at /s/<id>/aula-host.json, after the media
// sign-in check, and writes the meta element that names it into each HTML page of the site. A
// person who opens a video link can go back to the project, to the build and to its version.
//
// The trail has only the pages that its visitor can open (ADR 25): a reader sees the project and,
// when the build is a version of main, the version; a signed-in member also sees the draft, and
// the build with developer mode on. All links are absolute URLs of the app origin.

import { versionUrl } from "aula-cloud-core";
import type { TopBarData } from "aula-ui/data";

import type { Env, Settings } from "./env.ts";
import { developerModeOf } from "./preferences.ts";
import { versionsOfRepository } from "./cache.ts";
import { buildOfSite } from "./records.ts";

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
  if (build == null) throw new Error(`the site ${site} has no build`);
  const trail: { label: string; href: string }[] = [
    { label: build.repository, href: `${app}/projects/${encodeURIComponent(build.repository)}` },
  ];
  const version =
    build.branch === "main"
      ? (await versionsOfRepository(env, build.repository)).find(({ commit }) => commit === build.commit)
      : null;
  if (version != null) {
    trail.push({
      label: `version ${String(version.number)}`,
      href: `${app}${versionUrl(build.repository, version.number)}`,
    });
  }
  if (signedIn) {
    if (version == null) {
      trail.push({
        label: build.branch,
        href: `${app}/projects/${encodeURIComponent(build.repository)}/drafts/${branchPath(build.branch)}`,
      });
    }
    if (developerMode) trail.push({ label: shortCommit(build.commit), href: `${app}/builds/${build.id}` });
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
