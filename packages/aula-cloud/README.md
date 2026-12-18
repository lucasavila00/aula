# @beff/aula-cloud

A Cloudflare Worker that serves every player of aula. Each video bundle plays on the player of its own version of aula, so an old video keeps playing after an update.

```bash
npx @beff/aula-cloud@<version> init videos-app
cd videos-app
npm install
npm run dev      # test it locally: open http://localhost:8787/players/<version>/
npm run deploy   # then deploy it to Cloudflare
```

Test the project locally with `npm run dev` before `npm run deploy`: both use the same files.

`init` writes a Wrangler project: `package.json`, `wrangler.jsonc`, the Worker (`src/index.js`), `copy-players.js`, `.gitignore` and a README. `package.json` lists the players, one dependency for each: `"aula-player-<version>": "npm:@beff/aula-player@<version>"`. `npm run dev` and `npm run deploy` copy each installed player into `public/players/<version>/`, and the Worker serves `public/` (a player at `/players/<version>/`).

## Test an unreleased player

In the written project, change one line of `package.json` to a built player (`packages/aula-player/dist` of a checkout of aula) or its packed `.tgz`, then run `npm install` and `npm run dev`:

```json
"aula-player-<version>": "file:<path to the .tgz or the dist folder>"
```

The version is the one in the player's `aula-player.json`. A bundle of `aula site` from the same checkout has that version.

## Work on it

- `players.json` lists the released player versions. `pnpm version-packages` of a release adds the new version (`scripts/players.ts`). `init` adds the version of this package too.
- `src/init.ts` writes the project; `src/cli.ts` is the command.
- `packages/web-tests/tests/cloud.spec.ts` runs a written project with `npm run dev` and plays a video in it.
