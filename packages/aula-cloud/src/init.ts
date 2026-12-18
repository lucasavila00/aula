// `aula-cloud init <folder>`: writes the project of aula-cloud, a Cloudflare Worker that serves
// each player of aula at `/players/<version>/`. The project's `package.json` is its list of
// players: one dependency `aula-player-<version>` (`npm:@beff/aula-player@<version>`) for each
// released player and for the version of this package. `npm install` fetches them; the scripts
// `dev` and `deploy` copy each into `public/players/<version>/` (`copy-players.js`), then run
// `wrangler dev` or `wrangler deploy`. So `npm run dev` runs locally the files that
// `npm run deploy` ships. aula does not deploy.

import { basename, join } from "node:path";

/** The files that `init` writes. */
export interface InitFs {
  mkdir(path: string, options: { recursive: true }): Promise<unknown>;
  writeFile(path: string, text: string): Promise<void>;
}

/** The version of Wrangler of the project. */
const WRANGLER_VERSION = "4.176.0";

/** The port of `wrangler dev`. */
const DEV_PORT = 8787;

/** The headers of a cross-origin isolated page (`isolation-headers` of aula's engine). */
const ISOLATION_HEADERS = [
  ["Cross-Origin-Opener-Policy", "same-origin"],
  ["Cross-Origin-Embedder-Policy", "require-corp"],
  ["Cross-Origin-Resource-Policy", "same-origin"],
];

const WRANGLER = `{
  // The Worker of aula-cloud (npx @beff/aula-cloud init). Test it with \`npm run dev\`, then
  // deploy it with \`npm run deploy\`.
  "name": "aula-cloud",
  "main": "src/index.js",
  "compatibility_date": "2026-12-01",
  "assets": { "directory": "./public", "binding": "ASSETS", "run_worker_first": true }
}
`;

const WORKER = `// The Worker of aula-cloud: it serves the static assets (public/: each player at
// /players/<version>/), with the headers of a cross-origin isolated page.
const HEADERS = ${JSON.stringify(ISOLATION_HEADERS)};

export default {
  async fetch(request, env) {
    const asset = await env.ASSETS.fetch(request);
    const response = new Response(asset.body, asset);
    for (const [name, value] of HEADERS) response.headers.set(name, value);
    return response;
  },
};
`;

const COPY = `// Copies each installed player (node_modules/aula-player-*) into public/players/<version>/, the
// version of its aula-player.json. \`npm run dev\` and \`npm run deploy\` run it first.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";

mkdirSync("public/players", { recursive: true });

for (const name of readdirSync("node_modules").filter((one) => one.startsWith("aula-player-"))) {
  const manifest = \`node_modules/\${name}/aula-player.json\`;
  if (!existsSync(manifest)) throw new Error(\`\${name} has no aula-player.json: it is not a player of aula\`);
  const { format, aula } = JSON.parse(readFileSync(manifest, "utf8"));
  if (format !== 1) throw new Error(\`\${name} has the format \${format}, and this project reads the format 1\`);
  cpSync(\`node_modules/\${name}\`, \`public/players/\${aula}\`, { recursive: true, dereference: true });
}
`;

const GITIGNORE = "node_modules/\n.wrangler/\npublic/players/\n";

/** The manifest of the project in the folder `name`, with a player of each of `versions`. */
const manifest = (name: string, versions: readonly string[]): string =>
  JSON.stringify(
    {
      name: name.toLowerCase().replace(/[^a-z0-9-]+/g, "-") || "aula-cloud",
      private: true,
      type: "module",
      scripts: {
        dev: "node copy-players.js && wrangler dev",
        deploy: "node copy-players.js && wrangler deploy",
      },
      dependencies: Object.fromEntries(
        versions.map((version) => [`aula-player-${version}`, `npm:@beff/aula-player@${version}`]),
      ),
      devDependencies: { wrangler: WRANGLER_VERSION },
    },
    null,
    2,
  ) + "\n";

/** The commands that test the project locally and deploy it. */
export function nextSteps(versions: readonly string[]): string {
  const at = versions.at(-1) ?? "<version>";
  return [
    "npm install",
    `npm run dev      # test it locally: open http://localhost:${String(DEV_PORT)}/players/${at}/`,
    "npm run deploy   # then deploy it to Cloudflare",
  ].join("\n");
}

const readme = (versions: readonly string[]): string => `# aula-cloud

A Cloudflare Worker that serves the players of aula at \`/players/<version>/\`. A video bundle of \`aula site\` plays on the player of its own version of aula. \`npx @beff/aula-cloud init\` wrote this folder.

Test it locally before you deploy it. \`npm run dev\` runs the same files that \`npm run deploy\` ships:

\`\`\`bash
${nextSteps(versions)}
\`\`\`

## The players

\`package.json\` lists the players: one dependency \`"aula-player-<version>": "npm:@beff/aula-player@<version>"\` for each. \`npm run dev\` and \`npm run deploy\` copy each installed player into \`public/players/<version>/\` (\`copy-players.js\`). The Worker serves \`public/\`.

## Test an unreleased player

Change one line of \`package.json\` to a built player (\`packages/aula-player/dist\` of a checkout of aula) or its packed \`.tgz\`, then install again:

\`\`\`json
"aula-player-<version>": "file:<path to the .tgz or the dist folder>"
\`\`\`

The player goes in \`public/players/<version>/\`, at the version of its \`aula-player.json\`. A bundle of \`aula site\` from the same checkout has that version.
`;

/** Writes the project into `folder`, with a player of each of `versions`. Gives the versions,
 * sorted, each one time. */
export async function init(fs: InitFs, folder: string, versions: readonly string[]): Promise<string[]> {
  const sorted = [...new Set(versions)].toSorted((a, b) => a.localeCompare(b, "en", { numeric: true }));
  await fs.mkdir(join(folder, "src"), { recursive: true });
  await fs.writeFile(join(folder, "package.json"), manifest(basename(folder), sorted));
  await fs.writeFile(join(folder, "wrangler.jsonc"), WRANGLER);
  await fs.writeFile(join(folder, "src/index.js"), WORKER);
  await fs.writeFile(join(folder, "copy-players.js"), COPY);
  await fs.writeFile(join(folder, ".gitignore"), GITIGNORE);
  await fs.writeFile(join(folder, "README.md"), readme(sorted));
  return sorted;
}
