// A fixture that a test copies into a repository of its own, with the kit of the fixtures in the repository.
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** Copies the folder `fixtures/<name>` to `folder` and the example kit to `kit`. The modules of the copy import
 * the copy of the kit. */
export async function copiedFixture(name: string, folder: string, kit: string): Promise<void> {
  await fs.cp(path.join(ROOT, "fixtures", name), folder, { recursive: true });
  await fs.cp(path.join(ROOT, "examples/example-kit"), kit, { recursive: true });
  for (const file of (await fs.readdir(folder)).filter((one) => one.endsWith(".ts"))) {
    const at = path.join(folder, file);
    const text = await fs.readFile(at, "utf8");
    await fs.writeFile(at, text.replace('"../../examples/example-kit/', `"./${path.relative(folder, kit)}/`));
  }
}
