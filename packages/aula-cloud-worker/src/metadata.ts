// What the Worker reads of a build of the Container (contract 1, docs/contracts/build-play.md): the version of the installed aula CLI before `aula build`, which says
// whether it writes contract 1 at all, and then only the metadata file. Each refusal is one line:
// what is wrong, then the fix.

import {
  type BuildError,
  type BuildMetadata,
  CONTRACT,
  CONTRACT_AULA,
  noMetadata,
  type Read,
  readMetadata,
} from "aula-cloud-core";
import { parseJson } from "aula-engine/errors";

import { olderVersion } from "./behind.ts";

/** The line of a repository whose `node_modules` has no `@beff/aula-cli`. */
export const NO_CLI = "the repository has no @beff/aula-cli: add it to package.json";

/** Whether `version` is exactly `x.y.z`, with an optional prerelease. The version comes from a file of
 * the Container, and the Worker uses it in an address of npm and in a key of R2. */
export const isVersion = (version: string): boolean =>
  /^\d+\.\d+\.\d+(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/.test(version);

/** The line of an installed `@beff/aula-cli` whose version is not one. */
export const NO_VERSION =
  "the version of the installed @beff/aula-cli is not x.y.z: install @beff/aula-cli from npm again";

/** The first aula that writes the contract of this install: the first release of CONTRACT_AULA.
 * Before a release writes it, the table has no entry and `install`, the aula of this install, is
 * the first. */
const firstAula = (install: string): string => CONTRACT_AULA[CONTRACT]?.first ?? install;

/** The line of an aula that is older than the first aula of the contract of this install, or null
 * when it is not older. A version that is not `x.y.z` is not refused here (`isVersion`). */
export function tooOldAula(version: string, install: string): string | null | undefined {
  const first = firstAula(install);
  if (!olderVersion(version, first)) return null;
  return `aula ${version} does not write contract ${String(CONTRACT)}: use @beff/aula-cli ${first} or later`;
}

/** The text `text` of the metadata file of the aula `version` (the version of the installed CLI),
 * or the one line of its refusal. */
export function parseMetadata(text: string, version: string): Read<BuildMetadata> {
  const json = parseJson(text);
  if (json._tag === "Left") return { refused: noMetadata(`it is not JSON (${json.left.message})`) };
  return readMetadata(json.right, version);
}

/** The errors of the check of `aula build`, as the text of a failed pipeline: one line for each
 * error, with its video and chapter and its fix. */
export function errorsText(errors: readonly BuildError[]): string {
  return errors
    .map(({ video, chapter, message, fix }) => {
      const where = video == null ? "the repository" : chapter == null ? video : `${video} chapter ${String(chapter)}`;
      const line = `${where}: ${message}`;
      return fix == null || fix === "" ? line : `${line}\n  ${fix}`;
    })
    .join("\n");
}

/** The times of the phases of `aula build` as the steps that list shows, in place of the time
 * of the whole command. A check that failed ran no narration and no site. */
export function buildSteps(metadata: BuildMetadata): readonly { readonly step: string; readonly ms: number }[] {
  if (metadata.result === "failed") return [{ step: "aula check", ms: metadata.times.check }];
  return [
    { step: "aula check", ms: metadata.times.check },
    { step: "aula build", ms: metadata.times.site },
  ];
}
