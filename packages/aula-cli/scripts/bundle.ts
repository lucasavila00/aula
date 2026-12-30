// Writes the npm package into packages/aula-cli/dist/ (`pnpm build`, run before packing):
// `dist/proxy.js`, the `aula` command (src/proxy.ts), which starts the native program.
// The published manifest (package.publish.json, which pack-published.ts puts in place of package.json) has one
// optional dependency for each system: the package with its program, at the same version
// (packages/dev-scripts/pack-program.sh). npm installs only that of the computer.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { transform } from "rolldown/utils";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(PACKAGE, "dist");

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST);
const source = join(PACKAGE, "src/proxy.ts");
const proxy = await transform(source, readFileSync(source, "utf8"), { target: "node22" });
if (proxy.errors.length > 0) throw new Error(proxy.errors.map((one) => one.message).join("\n"));
writeFileSync(join(DIST, "proxy.js"), proxy.code, { mode: 0o755 });

const manifest: unknown = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"));
if (typeof manifest !== "object" || manifest == null) throw new Error("package.json is not an object");
const field = (key: string): unknown => Reflect.get(manifest, key);
const published = {
  name: field("name"),
  version: field("version"),
  type: field("type"),
  description: field("description"),
  license: field("license"),
  keywords: field("keywords"),
  repository: field("repository"),
  bin: { aula: "dist/proxy.js" },
  files: field("files"),
  // The releases of Node that have `process.execve`.
  engines: { node: "^22.15.0 || >=24" },
  publishConfig: { access: "public" },
  optionalDependencies: Object.fromEntries(
    ["linux-x64", "linux-arm64", "darwin-arm64"].map((system) => [`@beff/aula-cli-${system}`, field("version")]),
  ),
};
writeFileSync(join(PACKAGE, "package.publish.json"), JSON.stringify(published, null, 2) + "\n");
