// The entry file of the homepage build: it copies the one static page into the folder that its
// argument names, the root of the Pages site. `pnpm --filter aula-homepage build ../../site`.
import { copyFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const out = process.argv[2];
if (out == null) {
  process.stderr.write("usage: node build.ts <site folder>\n");
  process.exit(1);
}
const folder = resolve(process.env.INIT_CWD ?? process.cwd(), out);
mkdirSync(folder, { recursive: true });
copyFileSync(new URL("./index.html", import.meta.url), join(folder, "index.html"));
process.stdout.write(`homepage: ${join(folder, "index.html")}\n`);
