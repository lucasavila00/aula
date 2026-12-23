// `node packages/dev-scripts/contract-aula-version.ts`: the step of `pnpm version-packages` after
// `changeset version` that moves the last aula of each contract in CONTRACT_AULA (contract-aula.ts), and
// writes the new version in the image of aula-cloud of compose.yaml.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { CONTRACT } from "aula-cloud-core";

import { AULA_PACKAGE, releaseContractAula } from "./contract-aula.ts";

const ROOT = join(import.meta.dirname, "../..");

releaseContractAula(
  {
    read: (file) => readFileSync(join(ROOT, file), "utf8"),
    committed: (file) => execFileSync("git", ["show", `HEAD:${file}`], { cwd: ROOT, encoding: "utf8" }),
    write: (file, text) => writeFileSync(join(ROOT, file), text),
  },
  CONTRACT,
);

const COMPOSE = join(ROOT, "compose.yaml");
const { version }: { version: string } = JSON.parse(readFileSync(join(ROOT, AULA_PACKAGE), "utf8"));
const [before, after, ...more] = readFileSync(COMPOSE, "utf8").split(/(?<=ghcr\.io\/lucasavila00\/aula-cloud:)[\d.]+/);
if (after == null || more.length > 0) throw new Error("compose.yaml must have one version of the image of aula-cloud");
writeFileSync(COMPOSE, `${before}${version}${after}`);
