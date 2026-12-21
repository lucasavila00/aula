import type { BuildView } from "./pipeline-types.ts";
// Whether a site was made with an older aula than this app. The build of the Worker writes
// AULA_VERSION: the version of @beff/aula that this release of @beff/aula-cloud ships with.

import type { Capabilities } from "@beff/diy";
import { behindListLine, behindWarning } from "aula-cloud-core";

import type { BindingsCapability } from "./capabilities.ts";
import { readSite } from "./site.ts";

/** The version of @beff/aula, which the build of the Worker writes in (scripts/build.ts). */
declare const AULA_VERSION: string;

/** The numbers of a version `x.y.z`, or null when it is not one. */
function triple(version: string): readonly [number, number, number] | null | undefined {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (match?.[1] == null || match[2] == null || match[3] == null) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Whether version `made` is older than `app`, by semver of `x.y.z`. A version that is not
 * `x.y.z` is not older. The same version, or a newer one, is not older. */
export function olderVersion(madeText: string, appText: string): boolean {
  const made = triple(madeText);
  const app = triple(appText);
  if (made == null || app == null) return false;
  if (made[0] !== app[0]) return made[0] < app[0];
  if (made[1] !== app[1]) return made[1] < app[1];
  return made[2] < app[2];
}

/** Whether `site` was made with an older aula than this app. */
function behind(site: { readonly aula: string }): boolean {
  return olderVersion(site.aula, AULA_VERSION);
}

/** The warning of a passed build whose site is older than this app, or null. */
export async function behindOfBuild(
  capabilities: Capabilities<BindingsCapability>,
  built: BuildView | null | undefined,
): Promise<string | null | undefined> {
  const aula = await aulaOfBuild(capabilities, built);
  return aula == null ? null : behindWarning(aula, AULA_VERSION);
}

/** The list line of a passed build whose site is older than this app, or null. */
export async function behindListOfBuild(
  capabilities: Capabilities<BindingsCapability>,
  built: BuildView | null | undefined,
): Promise<string | null | undefined> {
  const aula = await aulaOfBuild(capabilities, built);
  return aula == null ? null : behindListLine(aula, AULA_VERSION);
}

/** The aula of a passed build whose site is older than this app, or null. */
async function aulaOfBuild(
  capabilities: Capabilities<BindingsCapability>,
  built: BuildView | null | undefined,
): Promise<string | null | undefined> {
  if (built == null || "errors" in built) return null;
  const site = await readSite(capabilities, built.site);
  if (site == null || !behind(site)) return null;
  return site.aula;
}
