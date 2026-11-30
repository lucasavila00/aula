// The examples of the Pages build: a hand-picked set of this repository's projects, which the
// page lists and plays before the viewer opens a folder. Their files ship with the build (main.ts
// bundles them with Vite), and so does their narration (narrate.ts makes it at build time).
//
// The examples are a workspace of their own: a package.json whose entry module lists only
// them, the example kit, and the framework package that the projects import, in `node_modules`.
// Node (narrate.ts) and the page load the same workspace, so they read the same script.

import type { FilesLike } from "aula-app";

/** The examples, by their folder in `projects/` (the slug of the project's title), in the order
 * the page lists them. */
export const EXAMPLES = ["from-chapter-module-to-video", "two-columns", "equity-formula"];

/** The entry module of the examples' workspace. */
const ENTRY = "projects/examples.ts";

/** The files that only the examples' workspace has: its package.json and its entry module. */
const OWN: Record<string, string> = {
  "package.json": JSON.stringify({ aula: { entry: ENTRY, theme: "example-kit" } }),
  "pnpm-workspace.yaml": "packages:\n  - projects/kit\n",
  [ENTRY]: [
    ...EXAMPLES.map((slug, i) => `import p${String(i)} from "./${slug}/index.ts";`),
    `export default [${EXAMPLES.map((_, i) => `p${String(i)}`).join(", ")}];`,
  ].join("\n"),
};

/** The path in the examples' workspace of the file at `path` in this repository, or null when the
 * workspace does not have it. */
function examplePath(path: string): string | null {
  if (path.endsWith(".test.ts")) return null;
  const [top, folder, ...rest] = path.split("/");
  if (top === "projects" && folder !== undefined && (folder === "kit" || EXAMPLES.includes(folder))) {
    return /\.(ts|json)$/.test(path) && rest.length > 0 ? path : null;
  }
  if (top === "packages" && folder === "aula-method") {
    const file = rest.join("/");
    return file === "package.json" || /^src\/[^/]+\.ts$/.test(file) ? `node_modules/@beff/aula-method/${file}` : null;
  }
  return null;
}

/** The examples' workspace. `sources` maps paths in this repository to their text; the files
 * that `examplePath` leaves out are not in the workspace. The files never change. */
export function exampleFiles(sources: Record<string, () => Promise<string>>): FilesLike {
  const files = new Map<string, () => Promise<string>>(
    Object.entries(OWN).map(([path, text]) => [path, () => Promise.resolve(text)]),
  );
  for (const [path, read] of Object.entries(sources)) {
    const at = examplePath(path);
    if (at !== null) files.set(at, read);
  }
  return {
    read: async (path) => (await files.get(path)?.()) ?? null,
    list: (folder) => {
      const prefix = folder === "" ? "" : `${folder}/`;
      const names = new Set<string>();
      for (const path of files.keys()) {
        if (!path.startsWith(prefix)) continue;
        const [name, ...rest] = path.slice(prefix.length).split("/");
        if (name !== undefined && rest.length > 0) names.add(name);
      }
      return Promise.resolve([...names].toSorted());
    },
    watch: () => undefined,
  };
}
