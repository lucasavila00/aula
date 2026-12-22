#!/usr/bin/env bash
# `bash packages/dev-scripts/pack-check.sh <folder>`: builds and packs the four npm packages
# into <folder> (aula.tgz, aula-cli.tgz, aula-method.tgz, aula-cloud.tgz), then
# checks the tarballs as a user gets them. CI runs it on each pull request (the job `pack` of ci.yml), and publish.yml runs it
# before `npm publish`, so a defect in a package shows on its pull request.
# The checks:
# - no manifest has development dependencies or scripts, or names a private package;
# - no tarball has tests or TypeScript sources (only declarations), each tarball has its
#   CHANGELOG.md, and no file breaks the rule of pack-sizes-check.ts;
# - the `aula` command of @beff/aula-cli runs the program of this commit;
# - the license files and fields: the engine has eSpeak NG (GPL-3.0-or-later), Skia PathOps and
#   the texts of misaki, spaCy and the Rust crates of its wasm (rust-licenses.ts), and the player of
#   @beff/aula-cli has the same texts and its third-party licenses; each tarball has
#   LICENSE, and each manifest has keywords;
# - the CLI from its tarball runs `aula check`, `aula timeline` and `aula build` on an example with its kit,
#   in an empty folder without the workspace; the player of the built site is the player of the package; and `aula --help` in a new folder;
# - a copy of the example/ of aula-cloud, with aula-cloud from its tarball, passes
#   `wrangler deploy --dry-run`;
# - consumer-pack-check.ts: no aula-engine import in the files, the authoring API type-checks and runs,
#   and `aula check` works, also under version skew;
# - types-pack-check.ts: the types of the tarball match its JS, and their comments have no issue
#   number and name no private package.
# PATH must have the program of this commit as `aula-<version>`: the `aula` command of the package runs it.
# `aula timeline` narrates with aula-voice: the CLI downloads the model on first use.
# `grep -q` stops reading early and fails a pipe under pipefail, so the checks send grep to
# /dev/null.
set -euo pipefail

if [ $# -ne 1 ]; then
  echo "usage: pack-check.sh <folder>" >&2
  exit 2
fi
mkdir -p "$1"
out=$(cd "$1" && pwd)
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"

program="aula-$(node -p 'require("./packages/aula-cli/package.json").version')"
if [ "$("$program" --commit)" != "$(git rev-parse HEAD)" ]; then
  echo "pack-check.sh: PATH has no $program of this commit: run \`pnpm build:aula\` and link target/aula to it" >&2
  exit 1
fi

pnpm --filter @beff/aula build
pnpm --filter @beff/aula-cli build
pnpm --filter @beff/aula-method build
# The build of @beff/aula-cloud runs the build of its Worker, then bundles its command.
pnpm --filter @beff/aula-cloud build
packages="aula aula-cli aula-method aula-cloud"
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
# No model, voice or music file: the CLI and the page load the hosted files from their hosts,
# or from the asset cache (pack-sizes.ts).
node packages/dev-scripts/pack-sizes-check.ts "$out/aula.tgz" "$out/aula-cli.tgz" "$out/aula-method.tgz" \
  "$out/aula-cloud.tgz"
# The packages that ship the engine have its license files: eSpeak NG (with the license field "MIT AND
# GPL-3.0-or-later"), Skia PathOps, and misaki (Apache-2.0) and spaCy (MIT), whose data the engine has
# (gb_gold.bin, gb_silver.bin, tagger.bin). @beff/aula-cli has them in the player, with the hash of the
# file in the name.
license() { tar -xOzf "$out/$1.tgz" package/package.json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).license'; }
player=package/dist/web/site/aula-npm
for file in espeak-ng-COPYING skia-pathops-NOTICE misaki-LICENSE spacy-LICENSE spacy-en_core_web_sm-LICENSE rust-crates-LICENSES; do
  tar -tzf "$out/aula.tgz" | grep -x "package/dist/licenses/$file.txt" > /dev/null
  hash=$(tar -xOzf "$out/aula.tgz" "package/dist/licenses/$file.txt" | sha256sum | cut -c1-8)
  tar -tzf "$out/aula-cli.tgz" | grep -x "$player/third-party-licenses/$file-$hash.txt" > /dev/null
done
for package in aula aula-cli; do [ "$(license "$package")" = "MIT AND GPL-3.0-or-later" ]; done
[ "$(license aula-method)" = "MIT" ]
[ "$(license aula-cloud)" = "MIT" ]
# The license texts of every Rust crate compiled into the engine wasm (#1609).
node packages/aula-engine/scripts/rust-licenses.ts --check "$out/aula.tgz"
tar -tzf "$out/aula-cli.tgz" | grep -Ex "$player/third-party-licenses-[0-9a-f]{8}\.md" > /dev/null
# The names of the player's files.
tar -tzf "$out/aula-cli.tgz" | grep -x 'package/dist/web/site/.player.json' > /dev/null
# Each tarball has the MIT text of aula's own code at its root, and each manifest has keywords.
for package in $packages; do
  tar -tzf "$out/$package.tgz" | grep -x 'package/LICENSE' > /dev/null
  tar -xOzf "$out/$package.tgz" package/package.json |
    node -e 'const k = JSON.parse(require("fs").readFileSync(0, "utf8")).keywords; if (!Array.isArray(k) || k.length === 0) process.exit(1)'
done

# aula-cloud from its tarball: its manifest has no dependency, only Wrangler as a peer. A copy of
# its example/ that installs the tarball writes its Wrangler config (`aula-cloud wrangler`), applies
# the migration files to a local database and passes `wrangler deploy --dry-run`: Wrangler bundles
# the Worker with its classes, reads the web app and builds the image of the Container (Docker).
# cloud.spec.ts of the web tests runs such an install with `wrangler dev`.
cloud=$(mktemp -d)
(
  cd "$cloud"
  tar -xzf "$out/aula-cloud.tgz"
  # The headers of the files of the web app.
  grep -x '/app/app-.*\.js' package/dist/public/_headers > /dev/null
  if node -e 'process.exit(require("./package/package.json").dependencies ? 0 : 1)'; then exit 1; fi
  node -e 'process.exit(require("./package/package.json").peerDependencies.wrangler ? 0 : 1)'
  cp -r package/example install
  cd install
  node -e '
    const p = require("./package.json");
    p.dependencies["@beff/aula-cloud"] = "file:" + process.argv[1];
    require("fs").writeFileSync("package.json", JSON.stringify(p));
  ' "$out/aula-cloud.tgz"
  npm install --no-audit --no-fund
  npx aula-cloud wrangler
  WRANGLER_SEND_METRICS=false npx wrangler d1 migrations apply DB --local --config .aula-cloud/wrangler.jsonc
  WRANGLER_SEND_METRICS=false npx wrangler deploy --dry-run --outdir out
  for name in Build BuildGate Builder Hosted Publisher Registry Source; do grep -x "  $name," out/worker.js > /dev/null; done
)
rm -rf "$cloud"

# The CLI from its tarball, in an empty folder: an example with its kit. The kit is a plain
# folder here: its workspace dependency comes from the install.
install=$(mktemp -d)
cp -r fixtures/first-video examples/example-kit "$install/"
(
  cd "$install"
  echo '{ "private": true, "type": "module" }' > package.json
  echo '{ "entry": "./index.ts", "theme": "./theme.ts", "language": "en" }' > first-video/aula.json
  printf 'const theme = {};\nexport default theme;\n' > first-video/theme.ts
  (cd example-kit && npm pkg delete dependencies)
  npm install "$out/aula.tgz" "$out/aula-cli.tgz" "$out/aula-method.tgz" ./example-kit
  cd first-video
  npx aula check
  npx aula timeline
  # aula-cloud serves the player of @beff/aula-cli to the pages that the program builds: the two are the
  # same files.
  npx aula build ../site
  node -e '
    const { readdirSync, readFileSync } = require("fs");
    const { files } = JSON.parse(readFileSync("../node_modules/@beff/aula-cli/package.json", "utf8")).aulaPlayer;
    const built = readdirSync("../site/aula-npm", { recursive: true, withFileTypes: true }).filter((e) => e.isFile());
    const names = new Set(built.map((e) => `${e.parentPath}/${e.name}`.slice("../site/aula-npm/".length)));
    const other = [...names].filter((n) => !(n in files)).concat(Object.keys(files).filter((n) => !names.has(n)));
    if (other.length > 0) throw new Error(`the player of the program is not the player of the package: ${other.join(", ")}`);
  '
)
rm -rf "$install"

# The CLI alone in a new folder: @beff/aula comes from its tarball too.
clean=$(mktemp -d)
(
  cd "$clean"
  npm init --yes > /dev/null
  npm install "$out/aula.tgz" "$out/aula-cli.tgz"
  npx aula --help
)
rm -rf "$clean"

AULA_TGZ="$out/aula.tgz" CLI_TGZ="$out/aula-cli.tgz" METHOD_TGZ="$out/aula-method.tgz" \
  node packages/dev-scripts/consumer-pack-check.ts
AULA_TGZ="$out/aula.tgz" METHOD_TGZ="$out/aula-method.tgz" node packages/dev-scripts/types-pack-check.ts
echo "pack check ok"
