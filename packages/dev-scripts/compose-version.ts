// `node packages/dev-scripts/compose-version.ts`: the step of `pnpm version-packages` after
// `changeset version` that writes the new version in the two images of aula-cloud of each Compose file.
import { readFileSync, writeFileSync } from "node:fs";
import { findPackageJSON } from "node:module";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const { version }: { version: string } = JSON.parse(
  readFileSync(findPackageJSON("@beff/aula", import.meta.url) ?? "", "utf8"),
);
for (const file of ["compose.yaml", "deploy/one-vm/compose.yaml"]) {
  const compose = join(ROOT, file);
  const parts = readFileSync(compose, "utf8").split(/(?<=ghcr\.io\/lucasavila00\/aula-cloud-(?:bff|git-build):)[\d.]+/);
  if (parts.length !== 3) throw new Error(`${file} must have one version of each image of aula-cloud`);
  writeFileSync(compose, parts.join(version));
}
