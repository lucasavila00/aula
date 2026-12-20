// The release step of CONTRACT_AULA (contract-aula.ts): the last of a contract lags by one release,
// and a new contract starts at the new version.
import { expect, test } from "vitest";

import { AULA_PACKAGE, CONTRACT_AULA_FILE, releaseContractAula } from "../contract-aula.ts";

/** The files of a release from `previous` to `next`, with the table `table`, in a Map: the fake
 * capability of the step. */
function release(previous: string, next: string, table: object) {
  const tree = new Map([
    [AULA_PACKAGE, JSON.stringify({ name: "@beff/aula", version: next })],
    [CONTRACT_AULA_FILE, JSON.stringify(table)],
  ]);
  const files = {
    read: (file: string) => tree.get(file) ?? "",
    committed: (file: string) => (file === AULA_PACKAGE ? JSON.stringify({ version: previous }) : ""),
    write: (file: string, text: string) => void tree.set(file, text),
  };
  return {
    run: (contract: number): unknown => {
      releaseContractAula(files, contract);
      return JSON.parse(tree.get(CONTRACT_AULA_FILE) ?? "");
    },
  };
}

test("the first release that writes a contract adds it with the new version as its first and last", () => {
  expect(release("0.42.0", "0.43.0", {}).run(1)).toEqual({ "1": { first: "0.43.0", last: "0.43.0" } });
});

test("a later release moves the last of its contract to the version before it", () => {
  const first = { "1": { first: "0.43.0", last: "0.43.0" } };
  expect(release("0.43.0", "0.44.0", first).run(1)).toEqual({ "1": { first: "0.43.0", last: "0.43.0" } });
  const moved = { "1": { first: "0.43.0", last: "0.44.0" } };
  expect(release("0.44.0", "0.45.0", moved).run(1)).toEqual({ "1": { first: "0.43.0", last: "0.44.0" } });
  expect(release("0.45.0", "0.46.0", moved).run(1)).toEqual({ "1": { first: "0.43.0", last: "0.45.0" } });
  // Versions compare by their numbers, not as text.
  expect(release("0.100.0", "0.101.0", moved).run(1)).toEqual({ "1": { first: "0.43.0", last: "0.100.0" } });
});

test("the release of a new contract closes the old one with the version before it", () => {
  const table = { "1": { first: "0.43.0", last: "0.48.0" } };
  const second = release("0.50.0", "0.51.0", table).run(2);
  expect(second).toEqual({ "1": { first: "0.43.0", last: "0.50.0" }, "2": { first: "0.51.0", last: "0.51.0" } });
  // The next release moves only the last of contract 2.
  expect(release("0.51.0", "0.52.0", Object(second)).run(2)).toEqual({
    "1": { first: "0.43.0", last: "0.50.0" },
    "2": { first: "0.51.0", last: "0.51.0" },
  });
  expect(release("0.52.0", "0.53.0", Object(second)).run(2)).toEqual({
    "1": { first: "0.43.0", last: "0.50.0" },
    "2": { first: "0.51.0", last: "0.52.0" },
  });
});

test("a run with no new version changes nothing", () => {
  expect(release("0.42.0", "0.42.0", {}).run(1)).toEqual({});
});
