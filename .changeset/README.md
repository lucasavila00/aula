# Changesets

Add a changeset with `pnpm changeset` in each PR that changes a published package. The published packages (`@beff/aula`, `@beff/aula-cli`, `@beff/aula-method` and `@beff/aula-voice`) are one fixed version group: they always release together with the same version. The release also makes one package with the `aula` program for each system (`@beff/aula-cli-linux-x64`, `@beff/aula-cli-linux-arm64` and `@beff/aula-cli-darwin-arm64`), at this version. They have no folder and no changeset. The CLI holds the web player of its version.

Each command of the CLI stops when the installed versions of `@beff/aula`, `@beff/aula-cli` and `@beff/aula-method` are different (ADR 15). A change to a private package that the CLI bundles is a change to `@beff/aula-cli`. Write each changeset for the user, in STE100.

## Release

1. Open a "Version packages" PR off `main`, and run `pnpm version-packages` in it: `changeset version`, the version of the images in `compose.yaml` and `deploy/one-vm/compose.yaml`, then the lock file. The owner merges it.
2. The owner pushes the tag `v<version>` on a commit of `main`:

   ```bash
   git tag v0.49.0 <commit of main>
   git push origin v0.49.0
   ```

`.github/workflows/publish.yml` does the rest, in this order. It stops at the first step that fails.

| Step | What it does |
| --- | --- |
| Check | The commit is in `main`, the tag is `v` and the version of the four packages, and the version is newer than each version on npm and each GitHub release. ghcr.io has no images of it (`release-check.sh`). |
| Engine | Builds the engine components one time, for all the steps below. |
| Programs | Builds the `aula` program for each system and packs it as an npm package (`pack-program.sh`), and installs and starts those for Linux. Linux builds the one for macOS too, and `macos-test.yml` tests it on a Mac each day, on `main`. |
| Packages | Packs and checks the other npm packages (`pack-check.sh`). |
| Image build | Builds the two images of aula-cloud, for Linux x64, as CI does (`pnpm build:cloud-images`). |
| Image push | Pushes the images to `ghcr.io/lucasavila00/aula-cloud-bff:<version>` and `ghcr.io/lucasavila00/aula-cloud-git-build:<version>`, each with its build attestation. |
| npm | Publishes the packages with OIDC: first the three of the program, then the others. It skips a version that npm has. |
| Release | Makes the GitHub release, with generated notes and no file. |
| Last check | npm, GitHub and ghcr.io have this version, and npm has it from the commit of the tag (`release-versions-check.ts`). It tries again for about 7 minutes. |

There is no dry run: fix a bad release with a new version. When a release stops for a reason that is not in the files, for example the network, run the failed job again. An image or a package that a stopped release pushed can stay: no GitHub release names it.

### When the last check is red

The release is public, but one place is different. The log names each difference.

1. If the log shows a network error, or a place was only slow, run the failed job again.
2. If a difference stays, make a new version. Do not move the tag, and do not publish the missing part by hand.

### The first image

A person can get an image only when its package is public. After the first release that pushes an image, the owner looks at its package one time:

1. Open the package [`aula-cloud-bff`](https://github.com/users/lucasavila00/packages/container/package/aula-cloud-bff) or [`aula-cloud-git-build`](https://github.com/users/lucasavila00/packages/container/package/aula-cloud-git-build) and then **Package settings**.
2. If the package is private, select **Change visibility** and **Public**. GitHub cannot make a public package private again.

[docs/cloud/install.md](../docs/cloud/install.md) is the page for the person who installs the image. The speech server [`kokoro-native-en`](https://github.com/lucasavila00/kokoro-native-en) has its own repository and image.

### A new npm package

The workflow can publish only a package that npm has already, and that trusts the workflow. For each new name, the owner does this one time, with npm 11.15 or later and `npm login`:

1. Publish an empty version from an empty folder:

   ```bash
   echo '{ "name": "@beff/<name>", "version": "0.0.0", "license": "MIT" }' > package.json
   npm publish --access public
   ```

2. Trust the workflow:

   ```bash
   npm trust github @beff/<name> --file publish.yml --repository lucasavila00/aula --allow-publish
   ```

3. Release in the next 2 days: npm drops a trust with no publish after [2 days](https://docs.npmjs.com/trusted-publishers). If it dropped it, delete it on the settings page of the package and do step 2 again.

`packages/dev-scripts/pack-check.sh` builds, packs and checks the four tarballs: no tests or sources, only types in `@beff/aula`, only what a page loads and its types in `@beff/aula-voice`, the changelogs, the licenses, an install with an example kit, version skew and the types. CI's lint job runs it on each PR.
