# @beff/aula-player

## 0.35.0

### Minor Changes

- 60b0244: New package `@beff/aula-player`: the web player of each version of aula, as a page template with no video in it, and `aula-player.json` (`{ "format": 1, "aula": "<version>" }`). New package `@beff/aula-cloud`: `npx @beff/aula-cloud init <folder>` writes a Cloudflare Wrangler project whose `package.json` lists every released player. Test it locally with `npm install` and `npm run dev`, then deploy it with `npm run deploy`. `aula site` and `aula web` write each page with the same function as a host of players.

### Patch Changes

- Updated dependencies [4ff4431]
- Updated dependencies [c31d8e6]
- Updated dependencies [cff16d2]
- Updated dependencies [eae8d30]
- Updated dependencies [259366a]
- Updated dependencies [4728196]
- Updated dependencies [4eed66f]
- Updated dependencies [755543f]
- Updated dependencies [dd60f33]
- Updated dependencies [1c98057]
- Updated dependencies [2466f21]
- Updated dependencies [26f6770]
  - @beff/aula@0.35.0
