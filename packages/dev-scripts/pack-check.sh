#!/usr/bin/env bash
# `bash packages/dev-scripts/pack-check.sh <folder>`: builds and packs the five npm packages
# into <folder> (aula.tgz, aula-cli.tgz, aula-method.tgz, aula-player.tgz, aula-cloud.tgz), then
# checks the tarballs as a user gets them. CI runs it on each pull request (the job `pack` of ci.yml), and publish.yml runs it
# before `npm publish`, so a defect in a package shows on its pull request.
# The checks:
# - no manifest has development dependencies or scripts, or names a private package;
# - no tarball has tests or TypeScript sources (only declarations), each tarball has its
#   CHANGELOG.md, and no file breaks the rule of pack-sizes-check.ts;
# - the license files and fields: the engine has eSpeak NG (GPL-3.0-or-later), Skia PathOps and
#   the texts of misaki, spaCy and the Rust crates of its wasm (rust-licenses.ts), and the CLI
#   has the page's third-party licenses; the CLI build itself stops when it inlines a package with
#   no license file (scripts/bundle.ts of aula-cli, from esbuild's metafile); each tarball has
#   LICENSE, and each manifest has keywords;
# - the CLI from its tarball runs `aula check` and `aula timeline` on an example with its kit, in
#   an empty folder without the workspace, and `aula --help` in a new folder;
# - the player has `aula-player.json`, an `index.html` with its slots unfilled and no dependency;
# - a copy of the example/ of aula-cloud, with aula-cloud from its tarball, passes
#   `wrangler deploy --dry-run`;
# - consumer-pack-check.ts: no aula-engine import in the files, the authoring API type-checks and runs,
#   and `aula check` works, also under version skew;
# - types-pack-check.ts: the types of the tarball match its JS, and their comments have no issue
#   number and name no private package.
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

# @beff/aula-cli (packages/aula-cli) is one bundle: the private package @beff/aula-cli
# (packages/aula-cli/scripts/bundle.ts) bundles its sources, the private packages
# (aula-voice, aula-project, aula-video) and the web app into it.
pnpm --filter @beff/aula build
pnpm --filter @beff/aula-cli build
pnpm --filter @beff/aula-method build
# The build of the Worker of aula-cloud writes the dist/ of @beff/aula-cloud.
pnpm --filter aula-cloud-worker build
# @beff/aula-player is the build of the page (packages/aula-player/dist, its
# `publishConfig.directory`), which the CLI's build made.
packages="aula aula-cli aula-method aula-player aula-cloud"
for package in $packages; do
  pnpm --dir "packages/$package" pack --out "$out/$package.tgz"
done
ls -l "$out"/*.tgz

# Each published manifest has no development dependencies, no scripts and names no private package.
# (`set -e` does not stop on a failed `! command`, so the checks use `if`.)
for package in $packages; do
  manifest=$(tar -xOzf "$out/$package.tgz" package/package.json)
  echo "$manifest"
  if grep -E '"(devDependencies|scripts)"|"(aula-engine|aula-voice|aula-music|aula-video|aula-site|aula-project|aula-player)"|workspace:' <<<"$manifest"; then exit 1; fi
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
  "$out/aula-player.tgz" "$out/aula-cloud.tgz"
# The packages that ship the engine have the license file of eSpeak NG and the license field
# "MIT AND GPL-3.0-or-later".
license() { tar -xOzf "$out/$1.tgz" package/package.json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).license'; }
for package in aula aula-cli; do
  tar -tzf "$out/$package.tgz" | grep -x 'package/dist/licenses/espeak-ng-COPYING.txt' > /dev/null
  tar -tzf "$out/$package.tgz" | grep -x 'package/dist/licenses/skia-pathops-NOTICE.txt' > /dev/null
  [ "$(license "$package")" = "MIT AND GPL-3.0-or-later" ]
done
[ "$(license aula-method)" = "MIT" ]
[ "$(license aula-cloud)" = "MIT" ]
# The player ships the engine: its notices are in third-party-licenses/, as in each site.
[ "$(license aula-player)" = "MIT AND GPL-3.0-or-later" ]
for file in espeak-ng-COPYING.txt skia-pathops-NOTICE.txt rust-crates-LICENSES.txt misaki-LICENSE.txt; do
  tar -tzf "$out/aula-player.tgz" | grep -x "package/third-party-licenses/$file" > /dev/null
done
# Both have the license texts of every Rust crate compiled into the engine wasm (#1609).
node packages/aula-engine/scripts/rust-licenses.ts --check "$out/aula.tgz" "$out/aula-cli.tgz"
tar -tzf "$out/aula-cli.tgz" | grep -x 'package/dist/web/site/third-party-licenses.md' > /dev/null
# The page's notices of the engine are the files of dist/licenses/ (web/shared.json).
grep -F '"web/site/third-party-licenses/espeak-ng-COPYING.txt": "licenses/espeak-ng-COPYING.txt"' <(tar -xOzf "$out/aula-cli.tgz" package/dist/web/shared.json) > /dev/null
grep -F '"web/site/third-party-licenses/rust-crates-LICENSES.txt": "licenses/rust-crates-LICENSES.txt"' <(tar -xOzf "$out/aula-cli.tgz" package/dist/web/shared.json) > /dev/null
# The license texts of misaki (Apache-2.0) and spaCy (MIT), whose data the engine ships
# (gb_gold.bin, gb_silver.bin, tagger.bin).
for package in aula aula-cli; do
  for file in misaki-LICENSE.txt spacy-LICENSE.txt spacy-en_core_web_sm-LICENSE.txt; do
    tar -tzf "$out/$package.tgz" | grep -x "package/dist/licenses/$file" > /dev/null
  done
done
# The page has them too (third-party-licenses/, from dist/licenses/ through web/shared.json).
for file in misaki-LICENSE.txt spacy-LICENSE.txt spacy-en_core_web_sm-LICENSE.txt; do
  grep -F "\"web/site/third-party-licenses/$file\": \"licenses/$file\"" <(tar -xOzf "$out/aula-cli.tgz" package/dist/web/shared.json) > /dev/null
done
# Each tarball has the MIT text of aula's own code at its root, and each manifest has keywords.
for package in $packages; do
  tar -tzf "$out/$package.tgz" | grep -x 'package/LICENSE' > /dev/null
  tar -xOzf "$out/$package.tgz" package/package.json |
    node -e 'const k = JSON.parse(require("fs").readFileSync(0, "utf8")).keywords; if (!Array.isArray(k) || k.length === 0) process.exit(1)'
done

# The player: its manifest, its page with every slot unfilled (no video in it), and no dependency.
tar -xOzf "$out/aula-player.tgz" package/aula-player.json |
  node -e 'const m = JSON.parse(require("fs").readFileSync(0, "utf8")); if (m.format !== 1 || m.aula !== process.argv[1]) process.exit(1)' \
    "$(tar -xOzf "$out/aula.tgz" package/package.json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).version')"
grep -F '{{aula:data}}' <(tar -xOzf "$out/aula-player.tgz" package/index.html) > /dev/null
grep -F '<title>{{aula:title}}</title>' <(tar -xOzf "$out/aula-player.tgz" package/index.html) > /dev/null
if tar -xOzf "$out/aula-player.tgz" package/package.json | grep -F '"dependencies"'; then exit 1; fi

# aula-cloud from its tarball: its manifest has no dependency, only Wrangler as a peer. A copy of
# its example/ that installs the tarball writes its Wrangler config (`aula-cloud wrangler`) and
# passes `wrangler deploy --dry-run`: Wrangler bundles the Worker with its classes, reads the web
# app and builds the image of the Container (Docker).
# cloud.spec.ts of the web tests runs such an install with `wrangler dev`.
cloud=$(mktemp -d)
(
  cd "$cloud"
  tar -xzf "$out/aula-cloud.tgz"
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
  WRANGLER_SEND_METRICS=false npx wrangler deploy --dry-run --outdir out
  for name in Build BuildGate Builder Hosted Registry Source; do grep -x "  $name," out/worker.js > /dev/null; done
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
