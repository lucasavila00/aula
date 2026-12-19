// `aula-cloud init <folder>`: writes the project of aula-cloud, a Cloudflare Worker that takes
// the sites of `aula site` through its MCP tool `upload`, keeps them in R2 and plays each at a link
// on the player of its aula version, and keeps the source of each root in git. The Worker is the
// build of packages/aula-cloud-worker (dist/worker.js, with dist/licenses/, and its web app,
// dist/app/, which goes into public/app/); the other files of the
// project are in template/. `init` copies both, and writes package.json and .dev.vars.
// The project's `package.json` is its list of players: one dependency `aula-player-<version>`
// (`npm:@beff/aula-player@<version>`) for each released player and for the version of this
// package. `npm install` fetches them; the scripts `dev` and `deploy` copy each into
// `public/players/<version>/` (`copy-players.js`), then run `wrangler dev` or `wrangler deploy`.
// So `npm run dev` runs locally the files that `npm run deploy` ships. Both first copy the hosted
// files of the app's language (`--language`, LANGUAGE of wrangler.jsonc) into R2
// (`copy-hosted.js`): the builds read them there. aula does not deploy.

import { basename, join } from "node:path";

/** The files that `init` reads and writes. */
export interface InitFs {
  readFile(path: string, encoding: "utf8"): Promise<string>;
  mkdir(path: string, options: { recursive: true }): Promise<unknown>;
  writeFile(path: string, text: string): Promise<void>;
  cp(from: string, to: string, options: { recursive: true }): Promise<void>;
}

/** Where `init` takes the files of the project. */
export interface Sources {
  /** The folder of the project files (template/ of this package). */
  readonly template: string;
  /** The built Worker (dist/worker.js of this package). */
  readonly worker: string;
  /** The licenses of the packages in the Worker (dist/licenses/). */
  readonly licenses: string;
  /** The web app of the Worker (dist/app/): its scripts and style. */
  readonly app: string;
}

const WRANGLER_VERSION = "4.176.0";

/** The port of `wrangler dev`. */
const DEV_PORT = 8787;

/** The files of template/ and their names in the project. npm leaves out a file named
 * .gitignore, so template/ has it as gitignore. */
const TEMPLATE: readonly (readonly [string, string])[] = [
  ["copy-players.js", "copy-players.js"],
  ["copy-hosted.js", "copy-hosted.js"],
  ["container", "container"],
  ["README.md", "README.md"],
  ["gitignore", ".gitignore"],
];

/** The settings of `npm run dev` (`.dev.vars`, which Git ignores): the app and the media origin
 * on the same port with two host names, a Keycloak on this machine, and the secret that signs the
 * upload URLs. */
const devVars = (secret: string): string => `APP_URL=http://localhost:${String(DEV_PORT)}
MEDIA_URL=http://127.0.0.1:${String(DEV_PORT)}
OIDC_ISSUER=http://127.0.0.1:8080/realms/aula
OIDC_CLIENT_ID=aula-cloud
UPLOAD_SECRET=${secret}
`;

/** The manifest of the project in the folder `name`, with a player of each of `versions`. */
const manifest = (name: string, versions: readonly string[]): string =>
  JSON.stringify(
    {
      name: name.toLowerCase().replace(/[^a-z0-9-]+/g, "-") || "aula-cloud",
      private: true,
      type: "module",
      scripts: {
        dev: "node copy-players.js && node copy-hosted.js --local && wrangler dev",
        deploy: "node copy-players.js && node copy-hosted.js --remote && wrangler deploy",
      },
      dependencies: Object.fromEntries(
        versions.map((version): [string, string] => [`aula-player-${version}`, `npm:@beff/aula-player@${version}`]),
      ),
      devDependencies: { wrangler: WRANGLER_VERSION },
    },
    null,
    2,
  ) + "\n";

/** The commands that test the project locally and deploy it. */
export function nextSteps(): string {
  return [
    "npm install",
    `npm run dev      # test it locally at http://localhost:${String(DEV_PORT)}/ (README.md)`,
    "npm run deploy   # then deploy it to Cloudflare",
  ].join("\n");
}

/** The line of the language in the template's wrangler.jsonc. */
const LANGUAGE_LINE = '"LANGUAGE": "en",';

/** Writes the project into `folder`, with a player of each of `versions`, the language of its
 * roots (`language`, in wrangler.jsonc) and `secret` (random) as the upload secret of
 * `npm run dev`. Gives the versions, sorted, each one time. */
export async function init(
  fs: InitFs,
  sources: Sources,
  folder: string,
  versions: readonly string[],
  language: string,
  secret: string,
): Promise<string[]> {
  const sorted = [...new Set(versions)].toSorted((a, b) => a.localeCompare(b, "en", { numeric: true }));
  await fs.mkdir(join(folder, "src"), { recursive: true });
  for (const [from, to] of TEMPLATE) await fs.cp(join(sources.template, from), join(folder, to), { recursive: true });
  const wrangler = await fs.readFile(join(sources.template, "wrangler.jsonc"), "utf8");
  if (!wrangler.includes(LANGUAGE_LINE)) throw new Error("the template's wrangler.jsonc has no LANGUAGE");
  await fs.writeFile(
    join(folder, "wrangler.jsonc"),
    wrangler.replace(LANGUAGE_LINE, `"LANGUAGE": ${JSON.stringify(language)},`),
  );
  await fs.cp(sources.worker, join(folder, "src/worker.js"), { recursive: true });
  await fs.cp(sources.licenses, join(folder, "licenses"), { recursive: true });
  await fs.cp(sources.app, join(folder, "public/app"), { recursive: true });
  await fs.writeFile(join(folder, "package.json"), manifest(basename(folder), sorted));
  await fs.writeFile(join(folder, ".dev.vars"), devVars(secret));
  return sorted;
}
