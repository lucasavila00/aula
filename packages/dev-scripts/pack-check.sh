#!/usr/bin/env bash
# `bash packages/dev-scripts/pack-check.sh <folder> <aula-cli-<system>.tgz>`: builds and packs the four npm packages
# into <folder> (aula.tgz, aula-cli.tgz, aula-method.tgz, aula-voice.tgz), then checks the tarballs as a user gets them. CI runs it on each pull request (the job `pack` of ci.yml), and publish.yml runs it
# before `npm publish`, so a defect in a package shows on its pull request.
# The checks:
# - no manifest has development dependencies or scripts, or names a private package;
# - no tarball has tests or TypeScript sources (only declarations), each tarball has its
#   CHANGELOG.md, and no file breaks the rule of pack-sizes-check.ts;
# - @beff/aula-cli has the package of the program for each system as an optional dependency, at its own version, and
#   its `aula` command runs the program of this commit;
# - @beff/aula has only its types and its texts, and @beff/aula-method has no JavaScript: the code is in
#   the program;
# - @beff/aula-voice has only the files that this commit makes for a page, with their types, and none of the entries
#   that are private to the repository;
# - the license fields: each tarball has LICENSE, and each manifest has keywords (pack-program.sh checks the licenses of
#   the program);
# - the CLI from its tarball runs `aula check`, `aula timeline` and `aula build` on an example with its kit,
#   in an empty folder without the workspace; the player of the built site is that of this commit; and `aula --help` in a new folder;
# - consumer-pack-check.ts: no aula-engine import in the files, `tsc` passes on a chapter,
#   and `aula check` works, also under version skew;
# - types-pack-check.ts: the types of the tarball are those of the source, their comments have no issue
#   number and name no private package, a kit can make its own declarations with them, and a page can use those of @beff/aula-voice.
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
pnpm --filter @beff/aula-voice bundle
packages="aula aula-cli aula-method aula-voice"
for package in $packages; do
  pnpm --silent --filter @beff/aula-cli pack-published "@beff/$package" "$out/$package.tgz"
done
ls -l "$out"/*.tgz

# Each published manifest has no development dependencies, no scripts and names no private package.
# (`set -e` does not stop on a failed `! command`, so the checks use `if`.)
for package in $packages; do
  manifest=$(tar -xOzf "$out/$package.tgz" package/package.json)
  echo "$manifest"
  if grep -E '"(devDependencies|scripts)"|"(aula-engine|aula-contract|aula-video|aula-project|aula-player|aula-ui)"|workspace:' <<<"$manifest"; then exit 1; fi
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
for package in $packages; do node packages/dev-scripts/pack-sizes-check.ts "$out/$package.tgz"; done
# What a project imports from @beff/aula and @beff/aula-method is in the program: the packages give the types.
if tar -tzf "$out/aula.tgz" | grep -vxE 'package/(package\.json|README\.md|CHANGELOG\.md|LICENSE|dist/.*\.d\.ts)'; then exit 1; fi
if tar -tzf "$out/aula-method.tgz" | grep -E '\.(js|map|wasm)$'; then exit 1; fi
# The command starts the program, which has all the other files of the CLI.
if tar -tzf "$out/aula-cli.tgz" | grep -vxE 'package/(package\.json|README\.md|CHANGELOG\.md|LICENSE|dist/proxy\.js)'; then exit 1; fi
# A page loads each file of dist/ by its URL, and the name of a file has the hash of its content.
voice_files='index\.js|index\.d\.ts|text-voice\.d\.ts|THIRD-PARTY-NOTICES\.txt|voice-(worker|worklet)-[0-9a-f]{8}\.js|voice(-threads)?-[0-9a-f]{8}\.wasm'
if tar -tzf "$out/aula-voice.tgz" | grep -vxE "package/(package\.json|README\.md|CHANGELOG\.md|LICENSE|dist/($voice_files))"; then exit 1; fi
voice=$(mktemp -d)
tar -xzf "$out/aula-voice.tgz" -C "$voice"
diff -r "$(pnpm --filter @beff/aula-voice exec pwd)/dist" "$voice/package/dist"
node -e '
  const { exports } = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  require("assert").deepStrictEqual(exports, {
    ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
    "./notices": "./dist/THIRD-PARTY-NOTICES.txt",
  });
' "$voice/package/package.json"
rm -rf "$voice"
license() { tar -xOzf "$out/$1.tgz" package/package.json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).license'; }
for package in $packages; do [ "$(license "$package")" = "MIT" ]; done
# Each tarball has the MIT text of aula's own code at its root, and each manifest has keywords.
for package in $packages; do
  tar -tzf "$out/$package.tgz" | grep -x 'package/LICENSE' > /dev/null
  tar -xOzf "$out/$package.tgz" package/package.json |
    node -e 'const k = JSON.parse(require("fs").readFileSync(0, "utf8")).keywords; if (!Array.isArray(k) || k.length === 0) process.exit(1)'
done

# The CLI from its tarball, in an empty folder: an example with its kit, and the
# theme of @beff/aula-method. The kit is a linked package out of the project of the video.
install=$(mktemp -d)
fixtures=$(pnpm --filter fixture-videos exec pwd)
examples=$(pnpm --filter example-kit exec pwd)
player=$(pnpm --filter @beff/aula-player exec pwd)
mkdir "$install/fixtures" "$install/kit"
cp -r "$fixtures/first-video" "$install/fixtures/"
cp -r "$examples/package.json" "$examples/example-kit" "$install/kit/"
(
  cd "$install"
  echo '{ "private": true, "type": "module" }' > package.json
  echo '{ "language": "en", "theme": "theme.ts", "title": "First", "playlists": [{ "id": "all", "title": "All",
    "videos": [{ "localId": "first-video", "title": "First video", "music": false,
      "thumbnail": "thumbnail.ts", "chapters": ["double-the-side.ts"] }] }] }' > fixtures/first-video/aula.json
  printf 'import { method } from "@beff/aula-method";\nexport default method;\n' > fixtures/first-video/theme.ts
  npm install "$out/aula.tgz" "$out/aula-cli.tgz" "$out/aula-method.tgz" "$program"
  ln -s ../kit node_modules/example-kit
  cd fixtures/first-video
  [ "$(npx aula --commit)" = "$(git -C "$root" rev-parse HEAD)" ]
  npx aula check
  npx aula timeline --video first-video
  # The site has the player of the build of this commit. It has each file of the times and the scenes that its page names,
  # the picture of each video that its list names, and no code of the video.
  npx aula build ../../site
  diff -r "$player/dist/site/aula-npm" ../../site/aula-npm
  node -e '
    const assert = require("assert");
    const { readdirSync, readFileSync } = require("fs");
    const site = "../../site/";
    const files = readdirSync(site, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => `${e.parentPath}/${e.name}`.replaceAll("//", "/").slice(site.length));
    const page = /<script id="aula-page" type="application\/json">(.*?)<\/script>/s.exec(readFileSync(`${site}first-video/index.html`, "utf8"));
    const { list, videos, files: folder } = JSON.parse(page[1]);
    const read = (name) => readFileSync(`${site}${folder}${name}`);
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
    for (const { videos } of JSON.parse(readFileSync(`${site}${list}`, "utf8")).playlists)
      for (const { thumbnail } of videos) {
        assert(thumbnail.startsWith(folder) && thumbnail.endsWith(".png"), `the picture ${thumbnail}`);
        named.add(thumbnail.slice(folder.length));
      }
    const saved = files.filter((file) => file.startsWith(folder)).map((file) => file.slice(folder.length));
    assert.deepStrictEqual(saved.toSorted(), [...named].toSorted(), "the saved files are those that the page and the list name");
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
AULA_TGZ="$out/aula.tgz" METHOD_TGZ="$out/aula-method.tgz" VOICE_TGZ="$out/aula-voice.tgz" \
  node packages/dev-scripts/types-pack-check.ts
echo "pack check ok"
