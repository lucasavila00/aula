// `node packages/dev-scripts/contract-aula-version.ts`: the step of `pnpm version-packages` after
// `changeset version` that moves the last aula of each contract in CONTRACT_AULA (contract-aula.ts).
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { CONTRACT } from "aula-cloud-core";

import { releaseContractAula } from "./contract-aula.ts";

const ROOT = join(import.meta.dirname, "../..");

releaseContractAula(
  {
    read: (file) => readFileSync(join(ROOT, file), "utf8"),
    committed: (file) => execFileSync("git", ["show", `HEAD:${file}`], { cwd: ROOT, encoding: "utf8" }),
    write: (file, text) => writeFileSync(join(ROOT, file), text),
  },
  CONTRACT,
);
