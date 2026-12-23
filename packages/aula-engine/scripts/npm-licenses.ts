// The licenses of the npm packages that a bundle inlines, from its inputs: the metafile of esbuild has
// them, and the module ids of the chunks of Vite.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface InlinedPackage {
  name: string;
  /** The text of its license file, or a note of its license field when it has no file. */
  license: string;
}

/** Packages of the author of aula that publish no license: the file gives only their names. */
const OWN = ["@beff/diy"];

/** The packages of `inputs` (paths from the folder `base`; it is `/` for absolute paths), sorted by name. Any other package with no
 * license file and no license field stops the build. */
export function inlinedPackages(base: string, inputs: readonly string[]): InlinedPackage[] {
  const folders = new Map<string, string>();
  for (const input of inputs) {
    const match = /^(.*\/node_modules\/)((?:@[^/]+\/)?[^/]+)\//.exec(input);
    if (match?.[1] != null && match[2] != null) folders.set(match[2], join(base, match[1], match[2]));
  }
  return [...folders]
    .toSorted(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, folder]) => {
      const file = readdirSync(folder).find((one) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(one));
      if (file != null) return { name, license: readFileSync(join(folder, file), "utf8") };
      const manifest: unknown = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
      const license: unknown = Reflect.get(Object(manifest), "license");
      const version = String(Reflect.get(Object(manifest), "version"));
      if (license == null && OWN.includes(name))
        return { name, license: `${name} ${version}: by the author of aula\n` };
      if (typeof license !== "string") throw new Error(`the build inlines ${name}, which has no license file or field`);
      return { name, license: `${name} ${version}: ${license} (the package has no license file)\n` };
    });
}
