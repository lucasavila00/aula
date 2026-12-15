// `pnpm build`, after `tsc` compiles src/ into dist/: writes the manifest of the published package
// (package.publish.json, which `prepack` puts in place of package.json): no development
// dependency, no script and no private package. @beff/aula is pinned to its workspace version.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));

const read = (path: string): object => {
  const json: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (typeof json !== "object" || json == null) throw new Error(`${path} is not an object`);
  return json;
};
const manifest = read(join(PACKAGE, "package.json"));
const field = (key: string): unknown => Reflect.get(manifest, key);
const aulaVersion = Reflect.get(read(join(PACKAGE, "../aula/package.json")), "version");
if (typeof aulaVersion !== "string") throw new Error("packages/aula/package.json has no version");
const published = {
  name: field("name"),
  version: field("version"),
  type: field("type"),
  description: field("description"),
  license: field("license"),
  keywords: field("keywords"),
  repository: field("repository"),
  files: field("files"),
  exports: {
    ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
  },
  engines: field("engines"),
  dependencies: { "@beff/aula": aulaVersion },
  publishConfig: { access: "public" },
};
writeFileSync(join(PACKAGE, "package.publish.json"), JSON.stringify(published, null, 2) + "\n");
