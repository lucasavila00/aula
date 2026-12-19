// `pnpm build`, after the build of the Worker (packages/aula-cloud-worker) and after `tsc` compiles
// src/ into dist/: copies the Worker, its web app and its licenses into dist/, and writes the manifest of the
// published package (package.publish.json, which `prepack` puts in place of package.json): the
// bin of dist/, no script, and the dependencies of package.json (Wrangler) with the player of this
// version, `aula-player-<version>` (whose hosted files `deploy` copies).
import { chmodSync, cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const WORKER = join(PACKAGE, "../aula-cloud-worker/dist");

cpSync(join(WORKER, "worker.js"), join(PACKAGE, "dist/worker.js"));
cpSync(join(WORKER, "licenses"), join(PACKAGE, "dist/licenses"), { recursive: true });
cpSync(join(WORKER, "app"), join(PACKAGE, "dist/app"), { recursive: true });

const json: unknown = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"));
if (typeof json !== "object" || json == null) throw new Error("package.json is not an object");
const field = (key: string): unknown => Reflect.get(json, key);
const version = String(field("version"));
const published = {
  name: field("name"),
  version,
  type: field("type"),
  description: field("description"),
  license: field("license"),
  keywords: field("keywords"),
  repository: field("repository"),
  bin: { "aula-cloud": "dist/cli.js" },
  files: field("files"),
  engines: field("engines"),
  dependencies: {
    ...Object(field("dependencies")),
    [`aula-player-${version}`]: `npm:@beff/aula-player@${version}`,
  },
  publishConfig: { access: "public" },
};
writeFileSync(join(PACKAGE, "package.publish.json"), JSON.stringify(published, null, 2) + "\n");
chmodSync(join(PACKAGE, "dist/cli.js"), 0o755);
