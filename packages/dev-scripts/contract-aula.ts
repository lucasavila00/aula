// The release step of CONTRACT_AULA of aula-cloud-core (its contract-aula.json): the first and the
// last released aula of each contract of `aula build` (ADR 36). `pnpm version-packages` runs
// contract-aula-version.ts after `changeset version`. The new version is not on npm yet, so the
// "last" of a contract is the version before it (it lags by one release), and a new contract gets
// the new version as its first and last: the cloud test builds only versions older than the
// checkout.

import type { ContractAula } from "aula-cloud-core";

/** The file of CONTRACT_AULA, from the root of the repository. */
export const CONTRACT_AULA_FILE = "packages/aula-cloud-core/src/contract-aula.json";

/** The package.json of `@beff/aula`: its version is the version of the release. */
export const AULA_PACKAGE = "packages/aula/package.json";

/** The files of the repository that the release step reads and writes. */
export interface ReleaseFiles {
  /** The text of a file of the working tree. */
  readonly read: (file: string) => string;
  /** The text of a file at the commit before `changeset version`. */
  readonly committed: (file: string) => string;
  readonly write: (file: string, text: string) => void;
}

type Table = Readonly<Partial<Record<string, ContractAula>>>;

/** Whether version `a` is older than `b` (`x.y.z`). */
const older = (a: string, b: string): boolean => a.localeCompare(b, "en", { numeric: true }) < 0;

/** The table after the release from `previous` to `next` of a source that writes `contract`: the
 * newest contract whose first is `previous` or older gets `previous` as its last, and `contract`,
 * when it has no entry, gets `next` as its first and last. */
function nextContractAula(table: Table, previous: string, next: string, contract: number): Table {
  if (previous === next) return table;
  const [written] = Object.entries(table)
    .flatMap(([key, aula]) => (aula != null && !older(previous, aula.first) ? [{ key, first: aula.first }] : []))
    .toSorted((a, b) => Number(b.key) - Number(a.key));
  const lastMoved: Table =
    written == null ? table : { ...table, [written.key]: { first: written.first, last: previous } };
  return lastMoved[String(contract)] == null
    ? { ...lastMoved, [String(contract)]: { first: next, last: next } }
    : lastMoved;
}

/** The version of a package.json text. */
const versionOf = (text: string): string => String(Reflect.get(Object(JSON.parse(text)), "version"));

/** Writes CONTRACT_AULA after `changeset version`, for a source that writes `contract`. */
export function releaseContractAula(files: ReleaseFiles, contract: number): void {
  const table: Table = Object(JSON.parse(files.read(CONTRACT_AULA_FILE)));
  const next = nextContractAula(
    table,
    versionOf(files.committed(AULA_PACKAGE)),
    versionOf(files.read(AULA_PACKAGE)),
    contract,
  );
  files.write(CONTRACT_AULA_FILE, `${JSON.stringify(next, null, 2)}\n`);
}
