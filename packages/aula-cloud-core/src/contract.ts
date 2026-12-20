// The build contract of `aula build --json-metadata` (ADR 36): the contract that this source
// writes, and the first and the last released aula of each contract. `pnpm version-packages`
// updates contract-aula.json (packages/dev-scripts/contract-aula.ts). The Worker refuses an aula
// older than the first of its contract, and the cloud test builds with the first and the last.

import table from "./contract-aula.json" with { type: "json" };

/** The contract that `aula build` of this source writes: the newest that its Worker reads. */
export const CONTRACT = 1;

/** The first and the last released aula that write a contract. */
export type ContractAula = { readonly first: string; readonly last: string };

/** The first and the last released aula of each contract, by its number. A contract that no
 * released aula writes yet has no entry. */
export const CONTRACT_AULA: Readonly<Partial<Record<string, ContractAula>>> = { ...table };
