// `node packages/dev-scripts/compose-version.ts`: the step of `pnpm version-packages` after
// `changeset version` that writes the new version in the two images of aula-cloud of compose.yaml.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const COMPOSE = join(ROOT, "compose.yaml");
const { version }: { version: string } = JSON.parse(readFileSync(join(ROOT, "packages/aula/package.json"), "utf8"));
const parts = readFileSync(COMPOSE, "utf8").split(
  /(?<=ghcr\.io\/lucasavila00\/aula-cloud-(?:bff|git-build):)[\d.]+/,
);
if (parts.length !== 3) throw new Error("compose.yaml must have one version of each image of aula-cloud");
writeFileSync(COMPOSE, parts.join(version));
