// `aula-cloud init <folder> --language <tag>`: writes the three files that the company owns.
// package.json has one dependency, this package at its exact version; .env has the settings;
// .gitignore keeps .env and the project that `aula-cloud deploy` and `dev` write (.aula-cloud/)
// out of git. Every other file comes from the installed version of this package.

import { basename, join } from "node:path";

/** The files that `init` writes. */
export interface InitFs {
  mkdir(path: string, options: { recursive: true }): Promise<unknown>;
  writeFile(path: string, text: string): Promise<void>;
}

/** The manifest of the install in the folder `name`. */
const manifest = (name: string, version: string): string =>
  JSON.stringify(
    {
      name: name.toLowerCase().replace(/[^a-z0-9-]+/g, "-") || "aula-cloud",
      private: true,
      dependencies: { "@beff/aula-cloud": version },
    },
    null,
    2,
  ) + "\n";

/** The settings, with the example values of the README and `secret` (random) as the upload
 * secret. The client secret and the Cloudflare lines are empty: `deploy` stops until they have values. */
const dotenv = (language: string, secret: string): string => `APP_URL=https://videos.example.com
MEDIA_URL=https://media.example.com
OIDC_ISSUER=https://keycloak.example.com/realms/videos
OIDC_CLIENT_ID=aula-cloud
OIDC_CLIENT_SECRET=
AULA_LANGUAGE=${language}
VISIBILITY=private
UPLOAD_SECRET=${secret}
CLOUDFLARE_ACCOUNT_ID=
CLOUDFLARE_API_TOKEN=
`;

/** The commands after `init`. */
export const nextSteps = (folder: string): string =>
  [
    `cd ${folder}`,
    "npm install",
    "npx aula-cloud dev      # test it locally at http://localhost:8787/",
    "npx aula-cloud deploy   # set the values of .env first",
  ].join("\n");

/** Writes package.json, .env and .gitignore into `folder`, for the `version` of this package and
 * the `language` of the repositories that the app builds. */
export async function init(
  fs: InitFs,
  folder: string,
  version: string,
  language: string,
  secret: string,
): Promise<void> {
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(join(folder, "package.json"), manifest(basename(folder), version));
  await fs.writeFile(join(folder, ".env"), dotenv(language, secret));
  await fs.writeFile(join(folder, ".gitignore"), "node_modules/\n.env\n.aula-cloud/\n");
}
