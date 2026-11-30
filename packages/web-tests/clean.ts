// Removes the outputs of the example projects, so the tests build them from scratch.
import { readFileSync, rmSync } from "node:fs";

import { EXAMPLES } from "./examples.ts";

const root = new URL("../../", import.meta.url);
const config = JSON.parse(readFileSync(new URL("package.json", root), "utf8")).lonim;

export default function clean() {
  const output = new URL(`${config.output}/`, root);
  for (const { slug } of EXAMPLES) rmSync(new URL(slug, output), { recursive: true, force: true });
}
