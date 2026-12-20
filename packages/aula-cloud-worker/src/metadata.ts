// The metadata file of `aula build --json-metadata`, contract 1: the one file that a build of the
// Container gives the Worker (reference/build.md of @beff/aula-method). The Worker reads the
// contract number first, refuses an aula that is too old or a contract that it does not know, and
// parses the rest with the Beff type of aula-cloud-core.

import {
  type AulaBuildError,
  type AulaBuildJson,
  type AulaBuildTimes,
  CONTRACT,
  CONTRACT_AULA,
  Parsers,
} from "aula-cloud-core";
import { parseJson } from "aula-engine/errors";

import { olderVersion } from "./behind.ts";

/** The first aula that writes the contract of this install (CONTRACT of aula-cloud-core, the newest
 * that it reads): the first release of CONTRACT_AULA. Before a release writes it, the table has no
 * entry and `install`, the aula of this install, is the first. */
const firstAula = (install: string): string => CONTRACT_AULA[CONTRACT]?.first ?? install;

/** The message of an aula that is older than the first aula with `aula build` (`firstAula`), or
 * null when it has `aula build`. A version that is not `x.y.z` is not refused here. */
export function tooOldAula(version: string, install: string): string | null | undefined {
  const first = firstAula(install);
  if (!olderVersion(version, first)) return null;
  return `aula ${version} has no aula build: use aula ${first} or later`;
}

/** The message of an aula that writes a contract that this install does not know. */
export const unknownContract = (version: string, contract: number): string =>
  `aula ${version} writes contract ${String(contract)}: this install reads up to ${String(CONTRACT)}: update aula-cloud`;

/** What the metadata file gave: its contract-1 value, the one-line refusal of an unknown contract,
 * or why it is not a metadata file. */
export type ParsedMetadata =
  | { readonly metadata: AulaBuildJson }
  | { readonly refused: string }
  | { readonly bad: string };

/** Reads the metadata file `text` of the aula `version`: its contract number, then its Beff type. */
export function parseMetadata(text: string, version: string | null | undefined): ParsedMetadata {
  const parsedJson = parseJson(text);
  if (parsedJson._tag === "Left") return { bad: "the metadata file (aula-build.json) is not JSON" };
  const value = parsedJson.right;
  if (typeof value !== "object" || value == null) return { bad: "the metadata file has a bad shape" };
  const contract: unknown = Reflect.get(value, "contract");
  if (typeof contract === "number" && (!Number.isInteger(contract) || contract < 1 || contract > CONTRACT)) {
    const snapshot: unknown = Reflect.get(value, "snapshot");
    const snapshotAula: unknown = Reflect.get(Object(snapshot), "aula");
    const of = version ?? (typeof snapshotAula === "string" ? snapshotAula : "unknown");
    return { refused: unknownContract(of, contract) };
  }
  const parsed = Parsers.AulaBuildJson.safeParse(value);
  if (!parsed.success) return { bad: "the metadata file has a bad shape" };
  return { metadata: parsed.data };
}

/** The errors of the check of an `aula build`, as the text of a failed build: one line for each
 * error, with its video and chapter and its fix. */
export function errorsText(errors: readonly AulaBuildError[]): string {
  return errors
    .map(({ video, chapter, message, fix }) => {
      const where = chapter == null ? video : `${video} chapter ${String(chapter)}`;
      const line = `${where}: ${message}`;
      return fix == null || fix === "" ? line : `${line}\n  ${fix}`;
    })
    .join("\n");
}

/** The times of the phases of an `aula build` as the steps that list shows, in place of the time
 * of the whole command. A check that failed ran no narration and no site. */
export function buildSteps(
  times: AulaBuildTimes,
  passed: boolean,
): readonly { readonly step: string; readonly ms: number }[] {
  return [
    { step: "aula check", ms: times.check },
    ...(passed
      ? [
          { step: "narration", ms: times.narration },
          { step: "aula site", ms: times.site },
        ]
      : []),
  ];
}
