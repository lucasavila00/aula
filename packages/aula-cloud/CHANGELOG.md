# @beff/aula-cloud

## 0.36.3

### Patch Changes

- 3996ce2: Accept the access tokens of Cloudflare Access for SaaS: their `aud` is the redirect URI of the sign-in, and their `client_id` claim is `OIDC_CLIENT_ID`.

## 0.36.2

### Patch Changes

- 2fdb2ed: `aula-cloud deploy` copies the hosted files of the language into R2 again. It took a missing file for one that R2 has, and copied none.

## 0.36.1

### Patch Changes

- 96d56a6: aula-cloud: the README is short, for the people who use the app. The new `OPERATING.md` is for an agent that installs, deploys and upgrades an install.
- bf7a931: aula-cloud works with an OIDC issuer that sets no custom audience, such as Cloudflare Access for SaaS: a token whose audience is `OIDC_CLIENT_ID` is valid, as one whose audience is `APP_URL`. The metadata of the MCP server names the scope `openid`, which such an issuer requires. With an issuer that has no `end_session_endpoint`, **Sign out** shows `/signed-out` and does not sign the browser in again. `docs/testing-cf.md` deploys and tests aula-cloud on Cloudflare with Access.
- c924584: The README says what aula-cloud gives a team first.
- 6fe9104: aula-cloud: the MCP server has `instructions` with the whole workflow, what a repository must have for its build, the rules of the tokens and the forms of a link, and each tool description covers its own limits. `aula-cloud help` and `--help` print the commands, the settings of `.env` and where `OPERATING.md` is.

## 0.36.0

### Minor Changes

- adb3842: aula-cloud builds each commit that is pushed to a branch of a repository, in a Cloudflare Container: `npm ci`, `aula check` and `aula site`. `list` gives the preview link of each video of a commit (`/r/<repository>/@<commit>/<video>/`), or the errors of its build. `publish` refuses a commit whose build failed, merges the commit into `main` when `main` moved, and gives the published links (`/r/<repository>/<video>/`). The Container has no Internet: it reaches only npm's registry and the hosted files of aula, which the app keeps in R2.

  `aula-cloud init` needs `--language <en|pt-BR|es>`, the language of the repositories that the app builds. `npm run dev` and `npm run deploy` first copy the hosted files of that language into R2.

  The `aula-player.json` of the player lists the hosted files of each language (`hosted`): the URL, the name and the SHA-256 of each file that `aula check` and `aula site` of a repository in it load.

- e1c5280: A company now keeps only one line of `@beff/aula-cloud` in its `package.json` and a `.env`. `aula-cloud init <folder> --language <tag>` writes only `package.json`, `.env` and `.gitignore`. `npx aula-cloud deploy` checks the settings, writes the Wrangler project into `.aula-cloud/`, copies the hosted files into R2, applies the D1 migrations and deploys. The first deploy and each upgrade are the same command. `deploy --dry-run` prints what `deploy` would do and the diff of `wrangler.jsonc`, and changes nothing on Cloudflare. `npx aula-cloud dev` runs the app on this machine. A setting with no value stops each command with the line to add to `.env`. `@beff/aula-cloud` depends on Wrangler and on every released player, so the project has no player lines, `npm run dev` or `npm run deploy` now.
- cd77cb9: aula-cloud keeps the source of each repository in git: one Cloudflare Artifacts repository for each, at `<APP_URL>/git/<repository>.git`. The new MCP tools `list`, `remote` and `publish` give the repositories and their branches, a git URL with a write token of one hour, and a fast-forward of `main`. A push that names `main` is refused. The Worker is now built TypeScript: `init` copies the built Worker and the project files, and the project depends only on Wrangler and the players.
- ec6cb04: The Worker of `aula-cloud init` takes videos from Claude and gives a link for each. Its MCP server (`/mcp`) has one tool, `upload`, which gives an upload URL that works one time, for one hour. Claude sends the folder of `aula site` to it as a tar; the app stores it in R2 and answers with the link `/v/<id>/`, which plays the video on the player of its aula version, from a second origin (`MEDIA_URL`). The app checks OIDC tokens of the issuer `OIDC_ISSUER` (Keycloak first) with the app's URL as the audience, and serves `/.well-known/oauth-protected-resource`. It refuses an upload with no valid `aula-bundle.json`, of an aula version with no player, or over 500 MB.
- d4c5d82: The front page of the web app (`/`) shows a banner for each repository, with its published videos under it: the title of each video of `main`, linked to its published link, or "No videos yet". The page of a repository shows its published videos by series, with the description and the chapter count of each. A menu on each banner has **Branches** and **Delete**; **Sign out** ends the session at the issuer too, so its client needs the post logout redirect URI `<APP_URL>/`. An upload or a build whose `aula-bundle.json` has no title, description or chapter count, or whose site list has no series, is refused.
- 7527f7e: `aula.json` takes an optional `cloud` field, the URL of an aula-cloud install: `"cloud": "https://videos.example.com"`. With it, the CLI downloads the hosted files (the voice weights, the taggers) from `<cloud>/<sha256>/<name>`, not from `aula.lucasavila.com`, with the same SHA-256 check and cache, and the pages of `aula site` load them from there. The aula-cloud Worker serves the hosted files of R2 at `/<sha256>/<name>` on the app's origin (404 when R2 does not have one), and its build Container gets them from the app too. `hosted` of `aula-player.json` lists every hosted file of each language (aula-voice, the tagger, the voices and the music stems), so `aula-cloud deploy` copies all of them into R2, in one bulk put. The `remote` tool tells Claude to set `cloud` in `aula.json`. So behind a firewall, only the domain of the install must be allowed.
- 178cecf: The MCP tool `show(links)` gives a card of each video in the chat of Claude (an MCP App): its name, its repository, branch and commit, and whether it is published. **Open the video** opens the link in a new tab; **Publish** publishes the commit through the tool `publish`. The view makes no request and holds no token.
- 16f7b96: aula-cloud has a web app: a person signs in at the issuer (the new setting `OIDC_CLIENT_ID` of `.env` is the client of the web app), sees the repositories, `main` and the branches of each, the code diff and the videos of a branch beside those of `main`, and publishes it. It creates and deletes repositories and deletes branches.
- 28b6e6d: Breaking: the folder with an `aula.json` is a repository. `VideoInputs.rootTheme` is now `repositoryTheme`, and each `aula` command takes `--repository <folder>` in place of `--root <folder>`. The documentation of the method, the help text of the CLI and the text of aula-cloud use the word "repository".

### Patch Changes

- 14f659c: The log of the app (`aula-cloud dev`, `wrangler tail`) gives the time of each step of each build: `aula-cloud build <repository>@<commit>: <step> <seconds> s`.
- 14f659c: A build no longer stays "building" for ever when the tar of its site ends in a separate piece: the Worker reads the output of tar to its end, so the Container ends the process and the build is written.
- f8a27b2: The web apps of aula are styled with Tailwind CSS classes: the aula-cloud web app, the player and the homepage and docs pages. They share one Tailwind setup and the page tokens of aula-engine, and keep only a small base layer of theme values and resets. The pages look the same.

## 0.35.0

### Minor Changes

- 60b0244: New package `@beff/aula-player`: the web player of each version of aula, as a page template with no video in it, and `aula-player.json` (`{ "format": 1, "aula": "<version>" }`). New package `@beff/aula-cloud`: `npx @beff/aula-cloud init <folder>` writes a Cloudflare Wrangler project whose `package.json` lists every released player. Test it locally with `npm install` and `npm run dev`, then deploy it with `npm run deploy`. `aula site` and `aula web` write each page with the same function as a host of players.
