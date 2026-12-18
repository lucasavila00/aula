// `aula-cloud init <folder>`: writes a Wrangler project that serves each player of aula. The
// project has its configuration (`wrangler.jsonc`), its Worker (`src/index.js`) and a copy of each
// installed player in `players/<version>/`. The Worker serves `/players/<version>/…` from the
// static assets, with the headers of a cross-origin isolated page. aula does not deploy it: the
// company runs `npx wrangler deploy` in the folder.

import { join } from "node:path";

/** The files that `init` reads and writes. */
export interface InitFs {
  mkdir(path: string, options: { recursive: true }): Promise<unknown>;
  writeFile(path: string, text: string): Promise<void>;
  readFile(path: string, encoding: "utf8"): Promise<string>;
  cp(from: string, to: string, options: { recursive: true }): Promise<void>;
}

/** The format of a player (`aula-player.json`) that this host reads. */
const PLAYER_FORMAT = 1;

/** The manifest of a player, next to its `index.html`. */
export const PLAYER_MANIFEST = "aula-player.json";

/** The headers of a cross-origin isolated page (`isolation-headers` of aula's engine). */
const ISOLATION_HEADERS = [
  ["Cross-Origin-Opener-Policy", "same-origin"],
  ["Cross-Origin-Embedder-Policy", "require-corp"],
  ["Cross-Origin-Resource-Policy", "same-origin"],
];

const WRANGLER = `{
  // The Worker of aula-cloud (npx @beff/aula-cloud init). Deploy it with \`npx wrangler deploy\`.
  "name": "aula-cloud",
  "main": "src/index.js",
  "compatibility_date": "2026-12-01",
  "assets": { "directory": "./players", "binding": "ASSETS", "run_worker_first": true }
}
`;

const WORKER = `// The Worker of aula-cloud: it serves each player at /players/<version>/, from the static
// assets (players/), with the headers of a cross-origin isolated page.
const HEADERS = ${JSON.stringify(ISOLATION_HEADERS)};
const PREFIX = "/players/";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(PREFIX)) return new Response("Not found", { status: 404 });
    url.pathname = url.pathname.slice(PREFIX.length - 1);
    const asset = await env.ASSETS.fetch(new Request(url, request));
    const response = new Response(asset.body, asset);
    for (const [name, value] of HEADERS) response.headers.set(name, value);
    return response;
  },
};
`;

/** The version of aula of the player in `folder`, from its `aula-player.json`. An error when the
 * player is not of the format that this host reads. */
async function playerVersion(fs: InitFs, folder: string): Promise<string> {
  const manifest: unknown = JSON.parse(await fs.readFile(join(folder, PLAYER_MANIFEST), "utf8"));
  const format: unknown = typeof manifest === "object" && manifest != null ? Reflect.get(manifest, "format") : null;
  const aula: unknown = typeof manifest === "object" && manifest != null ? Reflect.get(manifest, "aula") : null;
  if (format !== PLAYER_FORMAT || typeof aula !== "string") {
    throw new Error(
      `the player in ${folder} has the format ${String(format)}, and aula-cloud reads the format ${String(PLAYER_FORMAT)}: install the @beff/aula-cloud of its version`,
    );
  }
  return aula;
}

/** Writes the Wrangler project into `folder`, with a copy of each player of `players` (the
 * folders of the installed packages) in `players/<version>/`. Gives the versions. */
export async function init(fs: InitFs, folder: string, players: readonly string[]): Promise<string[]> {
  await fs.mkdir(join(folder, "src"), { recursive: true });
  await fs.writeFile(join(folder, "wrangler.jsonc"), WRANGLER);
  await fs.writeFile(join(folder, "src/index.js"), WORKER);
  const versions: string[] = [];
  for (const player of players) {
    const version = await playerVersion(fs, player);
    await fs.cp(player, join(folder, "players", version), { recursive: true });
    versions.push(version);
  }
  return versions;
}
