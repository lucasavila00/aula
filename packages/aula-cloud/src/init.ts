// `aula-cloud init <folder>`: writes the project of aula-cloud, a Cloudflare Worker that takes
// the sites of `aula site` through its MCP tool `upload`, keeps them in R2 and plays each at a link
// on the player of its aula version (the Worker: src/worker.ts). The project's `package.json` is its list of
// players: one dependency `aula-player-<version>` (`npm:@beff/aula-player@<version>`) for each
// released player and for the version of this package. `npm install` fetches them; the scripts
// `dev` and `deploy` copy each into `public/players/<version>/` (`copy-players.js`), then run
// `wrangler dev` or `wrangler deploy`. So `npm run dev` runs locally the files that
// `npm run deploy` ships. aula does not deploy.

import { basename, join } from "node:path";

import { TAR, WORKER } from "./worker.ts";

/** The files that `init` writes. */
export interface InitFs {
  mkdir(path: string, options: { recursive: true }): Promise<unknown>;
  writeFile(path: string, text: string): Promise<void>;
}

/** The versions of the dependencies of the project, pinned. The MCP server is Cloudflare's
 * stateless `createMcpHandler` (`agents/mcp/server`) with `@modelcontextprotocol/server`, the
 * version that this `agents` needs; `jose` checks the tokens. */
const DEPENDENCIES = {
  "@modelcontextprotocol/server": "2.4.0",
  agents: "0.37.1",
  jose: "6.3.1",
};
const WRANGLER_VERSION = "4.176.0";

/** The port of `wrangler dev`. */
const DEV_PORT = 8787;

/** The largest upload: 500 MB. */
const MAX_UPLOAD_BYTES = 500_000_000;

const WRANGLER = `{
  // The Worker of aula-cloud (npx @beff/aula-cloud init). Test it with \`npm run dev\`, then
  // deploy it with \`npm run deploy\`. README.md says how to set each value.
  "name": "aula-cloud",
  "main": "src/index.js",
  "compatibility_date": "2026-12-01",
  "assets": { "directory": "./public", "binding": "ASSETS", "run_worker_first": true },
  "r2_buckets": [{ "binding": "BUNDLES", "bucket_name": "aula-cloud-bundles" }],
  "vars": {
    // The URL of the app: the MCP server is at /mcp, and the audience of each token is this URL.
    "APP_URL": "https://videos.example.com",
    // The second origin, which serves the videos: their code cannot act as the app.
    "MEDIA_URL": "https://media.example.com",
    // The OIDC issuer of the tokens (a realm of Keycloak).
    "OIDC_ISSUER": "https://keycloak.example.com/realms/videos",
    "MAX_UPLOAD_BYTES": "${String(MAX_UPLOAD_BYTES)}"
  }
}
`;

/** The settings of `npm run dev` (`.dev.vars`, which Git ignores): the app and the media origin
 * on the same port with two host names, a Keycloak on this machine, and the secret that signs the
 * upload URLs. */
const devVars = (secret: string): string => `APP_URL=http://localhost:${String(DEV_PORT)}
MEDIA_URL=http://127.0.0.1:${String(DEV_PORT)}
OIDC_ISSUER=http://127.0.0.1:8080/realms/aula
UPLOAD_SECRET=${secret}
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

const GITIGNORE = "node_modules/\n.wrangler/\n.dev.vars\npublic/players/\n";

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
        [
          ...versions.map((version): [string, string] => [
            `aula-player-${version}`,
            `npm:@beff/aula-player@${version}`,
          ]),
          ...Object.entries(DEPENDENCIES),
        ].toSorted(([a], [b]) => a.localeCompare(b, "en")),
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

const readme = (versions: readonly string[]): string => `# aula-cloud

A Cloudflare Worker that gives a link for each video that Claude makes with aula. \`npx @beff/aula-cloud init\` wrote this folder. The players in it: ${versions.join(", ")}.

1. You add \`<APP_URL>/mcp\` as a connector of Claude. Claude signs you in at your OIDC issuer (Keycloak).
2. Claude builds the video: \`npx aula check\`, then \`npx aula site out/\`.
3. The MCP tool \`upload\` gives an upload URL. It works one time, for one hour.
4. Claude sends the folder: \`tar -C out -c --exclude=./assets . | curl --fail-with-body --data-binary @- <upload URL>\`. The answer is the link, \`<APP_URL>/v/<id>/\`. Each upload gives a new link, and a link never changes what it plays.

The app runs no code of an upload. It refuses an upload with no \`aula-bundle.json\` or with one that is not valid, an upload of an aula version that has no player here (\`no player for aula 0.30.0\`), and an upload larger than \`MAX_UPLOAD_BYTES\` (500 MB).

The link sends the viewer to the media origin (\`MEDIA_URL\`), which serves the files of the upload from R2 and the player of its aula version. The page that runs the code of a video is on the media origin, so that code cannot act as the app. Watching a link needs no token.

## Settings

| Setting | Where | What |
| --- | --- | --- |
| \`APP_URL\` | \`wrangler.jsonc\` | The URL of the app. Each token must have it as its audience (\`aud\`). |
| \`MEDIA_URL\` | \`wrangler.jsonc\` | The second origin. Route it to this Worker too: a custom domain, for example \`media.acme.com\`. |
| \`OIDC_ISSUER\` | \`wrangler.jsonc\` | The issuer of the tokens, for example \`https://keycloak.acme.com/realms/videos\`. The app reads its keys from its OIDC discovery. |
| \`MAX_UPLOAD_BYTES\` | \`wrangler.jsonc\` | The largest upload. |
| \`UPLOAD_SECRET\` | a secret | Signs the upload URLs: \`npx wrangler secret put UPLOAD_SECRET\`, with a long random value. |

The app serves \`/.well-known/oauth-protected-resource\`, which names the issuer, so Claude finds where to sign in. There is no login page, no session and no role: a valid token of the issuer for the app can upload.

### Keycloak

In the realm of \`OIDC_ISSUER\`, make a client for Claude. Give it a mapper of the type *Audience* with \`APP_URL\` as its *Included Custom Audience*, added to the access token.

## Test it locally

\`npm run dev\` runs the same files that \`npm run deploy\` ships, with the settings of \`.dev.vars\` (Git ignores it): the app at \`http://localhost:${String(DEV_PORT)}\`, the media origin at \`http://127.0.0.1:${String(DEV_PORT)}\` (the same port, another host name), R2 in \`.wrangler/\`, and the issuer \`http://127.0.0.1:8080/realms/aula\`. Change \`OIDC_ISSUER\` there to use another issuer; its client must put \`http://localhost:${String(DEV_PORT)}\` in the audience.

\`\`\`bash
${nextSteps()}
\`\`\`

Then, with a token of the issuer in \`$TOKEN\`:

\`\`\`bash
curl -H "Authorization: Bearer $TOKEN" -H "Accept: application/json, text/event-stream" \\
  -H "Content-Type: application/json" http://localhost:${String(DEV_PORT)}/mcp \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"upload","arguments":{}}}'
tar -C out -c --exclude=./assets . | curl --fail-with-body --data-binary @- <upload URL>
\`\`\`

Open the link that the upload gives.

## Deploy

\`\`\`bash
npx wrangler r2 bucket create aula-cloud-bundles
npx wrangler secret put UPLOAD_SECRET
npm run deploy
\`\`\`

A Worker takes a request body of at most 100 MB on the Free and Pro plans of Cloudflare.

## The players

\`package.json\` lists the players: one dependency \`"aula-player-<version>": "npm:@beff/aula-player@<version>"\` for each. \`npm run dev\` and \`npm run deploy\` copy each installed player into \`public/players/<version>/\` (\`copy-players.js\`). A new release of aula needs its player line here; an upload of a version with no player is refused.

## Test an unreleased player

Change one line of \`package.json\` to a built player (\`packages/aula-player/dist\` of a checkout of aula) or its packed \`.tgz\`, then install again:

\`\`\`json
"aula-player-<version>": "file:<path to the .tgz or the dist folder>"
\`\`\`

The player goes in \`public/players/<version>/\`, at the version of its \`aula-player.json\`. A site of \`aula site\` from the same checkout has that version.
`;

/** Writes the project into `folder`, with a player of each of `versions`, and `secret` (random)
 * as the upload secret of `npm run dev`. Gives the versions, sorted, each one time. */
export async function init(fs: InitFs, folder: string, versions: readonly string[], secret: string): Promise<string[]> {
  const sorted = [...new Set(versions)].toSorted((a, b) => a.localeCompare(b, "en", { numeric: true }));
  await fs.mkdir(join(folder, "src"), { recursive: true });
  await fs.writeFile(join(folder, "package.json"), manifest(basename(folder), sorted));
  await fs.writeFile(join(folder, "wrangler.jsonc"), WRANGLER);
  await fs.writeFile(join(folder, "src/index.js"), WORKER);
  await fs.writeFile(join(folder, "src/tar.js"), TAR);
  await fs.writeFile(join(folder, ".dev.vars"), devVars(secret));
  await fs.writeFile(join(folder, "copy-players.js"), COPY);
  await fs.writeFile(join(folder, ".gitignore"), GITIGNORE);
  await fs.writeFile(join(folder, "README.md"), readme(sorted));
  return sorted;
}
