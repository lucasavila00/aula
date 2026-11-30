// Removes the outputs of the example recipes, so the tests build them from scratch.
import { readFileSync, readdirSync, rmSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const config = JSON.parse(readFileSync(new URL("package.json", root), "utf8")).lonim;

export default function clean() {
  const output = new URL(`${config.output}/`, root);
  for (const slug of readdirSync(new URL("packages/example-videos/examples/", root))) {
    rmSync(new URL(slug, output), { recursive: true, force: true });
  }
}
