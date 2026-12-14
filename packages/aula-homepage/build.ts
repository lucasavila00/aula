// The entry file of the homepage build: it writes the one static page into the folder that its
// argument names, the root of the Pages site. `pnpm --filter aula-homepage build ../../site`.
// The page's favicon and the mark of its header are aula's mark (#1532), derived here from its
// one source, `@beff/aula-core/mark.svg`: index.html holds a comment in the place of each.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { faviconLink, inlineMark } from "@beff/aula-core/mark";

const out = process.argv[2];
if (out == null) {
  process.stderr.write("usage: node build.ts <site folder>\n");
  process.exit(1);
}
const mark = readFileSync(fileURLToPath(import.meta.resolve("@beff/aula-core/mark.svg")), "utf8");
const page = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const forms: [place: string, form: string][] = [
  ["<!-- aula:favicon -->", faviconLink(mark)],
  ["<!-- aula:mark -->", inlineMark(mark, "mark")],
];
const html = forms.reduce((text, [place, form]) => {
  if (!text.includes(place)) throw new Error(`index.html has no ${place}`);
  return text.replace(place, () => form);
}, page);
const folder = resolve(process.env.INIT_CWD ?? process.cwd(), out);
mkdirSync(folder, { recursive: true });
writeFileSync(join(folder, "index.html"), html);
process.stdout.write(`homepage: ${join(folder, "index.html")}\n`);
