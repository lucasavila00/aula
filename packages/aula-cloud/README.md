# @beff/aula-cloud

A Cloudflare Worker that serves every player of aula. Each video bundle plays on the player of its own version of aula, so an old video keeps playing after an update.

```bash
npx @beff/aula-cloud@<version> init videos-app
cd videos-app
npx wrangler deploy
```

`init` writes a Wrangler project: `wrangler.jsonc`, the Worker (`src/index.js`) and a copy of each player in `players/<version>/`. The Worker serves them at `/players/<version>/`.

## Work on it

- The package depends on each published `@beff/aula-player` by an npm alias, `aula-player-<version>`. `pnpm build` writes that list into the published manifest (`scripts/build.ts`).
- `src/init.ts` writes the project; `src/cli.ts` is the command.
