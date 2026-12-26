#!/usr/bin/env bash
# `bash packages/dev-scripts/pack-check.sh <folder> <aula-cli-<system>.tgz>`: builds and packs the three npm packages
# into <folder> (aula.tgz, aula-cli.tgz, aula-method.tgz), then checks the tarballs as a user gets them. CI runs it on each pull request (the job `pack` of ci.yml), and publish.yml runs it
# before `npm publish`, so a defect in a package shows on its pull request.
# The checks:
# - no manifest has development dependencies or scripts, or names a private package;
# - no tarball has tests or TypeScript sources (only declarations), each tarball has its
#   CHANGELOG.md, and no file breaks the rule of pack-sizes-check.ts;
# - @beff/aula-cli has the package of the program for each system as an optional dependency, at its own version, and
#   its `aula` command runs the program of this commit;
# - @beff/aula has only its types and its texts, and @beff/aula-method has no JavaScript: the code is in
#   the program;
# - the license files and fields: the player of @beff/aula-cli has the texts of
#   Skia PathOps and the Rust crates of its wasm, and its
#   third-party licenses; each tarball has LICENSE, and each manifest has keywords;
# - the CLI from its tarball runs `aula check`, `aula timeline` and `aula build` on an example with its kit,
#   in an empty folder without the workspace; the player of the built site is the player of the package with the files of the voices; and `aula --help` in a new folder;
# - consumer-pack-check.ts: no aula-engine import in the files, `tsc` passes on a chapter,
#   and `aula check` works, also under version skew;
# - types-pack-check.ts: the types of the tarball are those of the source, and their comments have no issue
#   number and name no private package.
# <aula-cli-<system>.tgz> is the package of the program of this commit for this system (pack-program.sh).
# `aula timeline` narrates with aula-voice: the CLI downloads the model on first use.
# `grep -q` stops reading early and fails a pipe under pipefail, so the checks send grep to
# /dev/null.
set -euo pipefail

if [ $# -ne 2 ]; then
  echo "usage: pack-check.sh <folder> <aula-cli-<system>.tgz>" >&2
  exit 2
fi
mkdir -p "$1"
out=$(cd "$1" && pwd)
program=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"

pnpm --filter @beff/aula build
pnpm --filter @beff/aula-cli build
pnpm --filter @beff/aula-method build
# The web app of aula-cloud, for the stylesheet check of CI.
pnpm --filter aula-cloud-client build
packages="aula aula-cli aula-method"
for package in $packages; do
  pnpm --dir "packages/$package" pack --out "$out/$package.tgz"
done
ls -l "$out"/*.tgz

# Each published manifest has no development dependencies, no scripts and names no private package.
# (`set -e` does not stop on a failed `! command`, so the checks use `if`.)
for package in $packages; do
  manifest=$(tar -xOzf "$out/$package.tgz" package/package.json)
  echo "$manifest"
  if grep -E '"(devDependencies|scripts)"|"(aula-engine|aula-voice|aula-music|aula-video|aula-project|aula-player)"|workspace:' <<<"$manifest"; then exit 1; fi
done

for package in $packages; do
  echo "== $package: $(tar -tzf "$out/$package.tgz" | wc -l) files"
  tar -tvzf "$out/$package.tgz"
  tar -tzf "$out/$package.tgz" | grep -x 'package/CHANGELOG.md' > /dev/null
  if tar -tzf "$out/$package.tgz" | grep -P '\.test\.|(?<!\.d)\.ts$'; then exit 1; fi
done
tar -xOzf "$out/aula-cli.tgz" package/package.json | node -e '
  const { version, optionalDependencies } = JSON.parse(require("fs").readFileSync(0, "utf8"));
  const systems = ["linux-x64", "linux-arm64", "darwin-arm64"];
  const wanted = Object.fromEntries(systems.map((system) => [`@beff/aula-cli-${system}`, version]));
  require("assert").deepStrictEqual(optionalDependencies, wanted);
'
# No model, voice or music file: the CLI and the page load the hosted files from their hosts,
# or from the asset cache (pack-sizes.ts).
node packages/dev-scripts/pack-sizes-check.ts "$out/aula.tgz" "$out/aula-cli.tgz" "$out/aula-method.tgz"
# What a repository imports from @beff/aula and @beff/aula-method is in the program: the packages give the types.
if tar -tzf "$out/aula.tgz" | grep -vxE 'package/(package\.json|README\.md|CHANGELOG\.md|LICENSE|dist/.*\.d\.ts)'; then exit 1; fi
if tar -tzf "$out/aula-method.tgz" | grep -E '\.(js|map|wasm)$'; then exit 1; fi
# @beff/aula-cli ships the engine in the player, so it has the license files of the engine: Skia PathOps and its Rust crates. The name of each file has the hash of the file.
license() { tar -xOzf "$out/$1.tgz" package/package.json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).license'; }
player=package/dist/web/site/aula-npm
for file in skia-pathops-NOTICE rust-crates-LICENSES; do
  tar -tzf "$out/aula-cli.tgz" | grep -Ex "$player/third-party-licenses/$file-[0-9a-f]{8}\.txt" > /dev/null
done
for package in $packages; do [ "$(license "$package")" = "MIT" ]; done
tar -tzf "$out/aula-cli.tgz" | grep -Ex "$player/third-party-licenses-[0-9a-f]{8}\.md" > /dev/null
# The names of the player's files.
tar -tzf "$out/aula-cli.tgz" | grep -x 'package/dist/web/site/.player.json' > /dev/null
# Each tarball has the MIT text of aula's own code at its root, and each manifest has keywords.
for package in $packages; do
  tar -tzf "$out/$package.tgz" | grep -x 'package/LICENSE' > /dev/null
  tar -xOzf "$out/$package.tgz" package/package.json |
    node -e 'const k = JSON.parse(require("fs").readFileSync(0, "utf8")).keywords; if (!Array.isArray(k) || k.length === 0) process.exit(1)'
done

# The CLI from its tarball, in an empty folder: an example with its kit, and the
# theme of @beff/aula-method. The kit is a linked package out of the repository of the video.
install=$(mktemp -d)
mkdir "$install/fixtures" "$install/kit"
cp -r fixtures/first-video "$install/fixtures/"
cp -r examples/package.json examples/example-kit "$install/kit/"
(
  cd "$install"
  echo '{ "private": true, "type": "module" }' > package.json
  echo '{ "entry": "./index.ts", "theme": "./theme.ts", "language": "en" }' > fixtures/first-video/aula.json
  printf 'import { method } from "@beff/aula-method";\nexport default method;\n' > fixtures/first-video/theme.ts
  npm install "$out/aula.tgz" "$out/aula-cli.tgz" "$out/aula-method.tgz" "$program"
  ln -s ../kit node_modules/example-kit
  cd fixtures/first-video
  [ "$(npx aula --commit)" = "$(git -C "$root" rev-parse HEAD)" ]
  npx aula check
  npx aula timeline
  # aula-cloud serves the player of @beff/aula-cli to the pages that the program builds. A site of a plain `aula build`
  # has the files of the package, and the files that only a page whose browser speaks loads (`live` of .player.json), each with
  # the bytes of the build of this commit. It has each file of the times and the scenes that its page names, and no code
  # of the video.
  npx aula build ../../site
  PLAYER="$root/packages/aula-cli/web/site" node -e '
    const { existsSync, readdirSync, readFileSync } = require("fs");
    const package = "../../node_modules/@beff/aula-cli";
    const { files } = JSON.parse(readFileSync(`${package}/package.json`, "utf8")).aulaPlayer;
    const { live } = JSON.parse(readFileSync(`${package}/dist/web/site/.player.json`, "utf8"));
    const expected = new Map(Object.entries(files).map(([path, { file }]) => [`aula-npm/${path}`, `${package}/${file}`]));
    for (const file of live) {
      if (expected.has(file)) throw new Error(`the package has a file that only a page whose browser speaks loads: ${file}`);
      expected.set(file, `${process.env.PLAYER}/${file}`);
    }
    const built = readdirSync("../../site/aula-npm", { recursive: true, withFileTypes: true }).filter((e) => e.isFile());
    const other = built.map((e) => `${e.parentPath}/${e.name}`.slice("../../site/".length)).filter((n) => !expected.has(n));
    for (const [name, file] of expected)
      if (!existsSync(`../../site/${name}`) || !readFileSync(`../../site/${name}`).equals(readFileSync(file))) other.push(name);
    if (other.length > 0)
      throw new Error(`the player of the program is not the player of the package with these files: ${other.join(", ")}`);
  '
  node -e '
    const assert = require("assert");
    const { readdirSync, readFileSync } = require("fs");
    const site = "../../site/";
    const files = readdirSync(site, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => `${e.parentPath}/${e.name}`.replaceAll("//", "/").slice(site.length));
    const page = /<script id="aula-page" type="application\/json">(.*?)<\/script>/s.exec(readFileSync(`${site}index.html`, "utf8"));
    const { videos, mixFolder } = JSON.parse(page[1]).host.saved;
    const read = (name) => readFileSync(`${site}${mixFolder}${name}`);
    const named = new Set();
    // Each saved file in the data has its name and its number of bytes.
    const take = (data) => {
      if (data == null || typeof data !== "object") return;
      if (/^[\da-f]{64}$/.test(data.name) && data.bytes != null && data.host == null) {
        assert.strictEqual(read(data.name).length, data.bytes, `the saved file ${data.name}`);
        named.add(data.name);
      }
      Object.values(data).forEach(take);
    };
    for (const { thumbnail, times } of Object.values(videos)) {
      take(thumbnail);
      for (const name of Object.values(times)) {
        named.add(name);
        const { chapters } = JSON.parse(read(name));
        assert(chapters.length > 1, "the times have the title card and the chapters");
        for (const chapter of chapters) assert.strictEqual(chapter.sound.kind, "spoken");
        take(chapters);
      }
    }
    assert(named.size > 3, "the page names the times and the scenes");
    const saved = files.filter((file) => file.startsWith(mixFolder)).map((file) => file.slice(mixFolder.length));
    assert.deepStrictEqual(saved.toSorted(), [...named].toSorted(), "the saved files are those that the page names");
    const code = files.filter((file) => !file.startsWith("aula-npm/") && /\.([cm]?[jt]sx?|map|wasm)$/.test(file));
    assert.deepStrictEqual(code, [], "the site has no code of the video");
  '
)
rm -rf "$install"

# The CLI alone in a new folder: @beff/aula comes from its tarball too.
clean=$(mktemp -d)
(
  cd "$clean"
  npm init --yes > /dev/null
  npm install "$out/aula.tgz" "$out/aula-cli.tgz" "$program"
  npx aula --help
)
rm -rf "$clean"

AULA_TGZ="$out/aula.tgz" CLI_TGZ="$out/aula-cli.tgz" METHOD_TGZ="$out/aula-method.tgz" PROGRAM_TGZ="$program" \
  node packages/dev-scripts/consumer-pack-check.ts
AULA_TGZ="$out/aula.tgz" METHOD_TGZ="$out/aula-method.tgz" node packages/dev-scripts/types-pack-check.ts
echo "pack check ok"
