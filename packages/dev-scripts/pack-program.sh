#!/usr/bin/env bash
# `bash packages/dev-scripts/pack-program.sh <linux-x64|linux-arm64|darwin-arm64> <folder>`: builds the aula
# program of a release for that system (`pnpm build:aula`), and packs it into <folder> as aula-cli-<system>.tgz,
# the npm package @beff/aula-cli-<system>. Linux x64 builds linux-x64 and darwin-arm64, and Linux arm64 builds
# linux-arm64. The package has the program, `aula`, the folder `typescript` with the native TypeScript that it starts
# (packages/aula-cli/scripts/typescript.ts), and the folder `licenses` with the licenses of all of it (packages/aula-cli/scripts/program-licenses.ts). Its version is that of @beff/aula-cli, which has it as an optional dependency
# (packages/aula-cli/scripts/bundle.ts). It is no folder of the workspace: only this script makes it.
# Then it checks the licenses of the package, and installs and starts it as a person does
# (program-install-check.sh). Linux cannot start the program for macOS: it checks the CPU and the signature
# (mac-program-check.ts), and macos-test.yml starts it on a Mac.
# .github/workflows/program.yml and program-macos.yml run it.
set -euo pipefail

if [ $# -ne 2 ]; then
  echo "usage: pack-program.sh <system> <folder>" >&2
  exit 2
fi
system=$1
mkdir -p "$2"
out=$(cd "$2" && pwd)
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"

case "$system" in
  linux-x64) target=x86_64-unknown-linux-musl ;;
  linux-arm64) target=aarch64-unknown-linux-musl ;;
  darwin-arm64) target=aarch64-apple-darwin ;;
  *)
    echo "pack-program.sh: aula has no program for $system" >&2
    exit 1
    ;;
esac

pnpm build:aula "$target"

version=$(node -p 'require("./packages/aula-cli/package.json").version')
name="aula-cli-$system"
archive="$out/$name.tgz"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/pack" "$work/unpacked"
install -m 755 "target/$target/release/aula" "$work/pack/aula"
node packages/aula-cli/scripts/program-licenses.ts "$target" "$system" "$work/pack/licenses"
node packages/aula-cli/scripts/typescript.ts "$system" "$work/pack"
cp LICENSE "$work/pack/LICENSE"
cat > "$work/pack/package.json" << EOF
{
  "name": "@beff/$name",
  "version": "$version",
  "description": "The aula program for $system. Install @beff/aula-cli: npm then installs the package of your system.",
  "license": "MIT",
  "repository": { "type": "git", "url": "git+https://github.com/lucasavila00/aula.git" },
  "os": ["${system%-*}"],
  "cpu": ["${system#*-}"],
  "publishConfig": { "access": "public" }
}
EOF
cat > "$work/pack/README.md" << EOF
# @beff/$name

The \`aula\` program of [aula](https://github.com/lucasavila00/aula) for $system. Do not install this package: install [\`@beff/aula-cli\`](https://www.npmjs.com/package/@beff/aula-cli), and npm installs the package of your system with it.

aula's own code is MIT (\`LICENSE\`). \`licenses/\` has the licenses of the other code in the program, and of TypeScript, which is in \`typescript/\`.
EOF
npm pack "$work/pack" --pack-destination "$work" > /dev/null
mv "$work/beff-$name-$version.tgz" "$archive"

tar -xzf "$archive" -C "$work/unpacked"
package="$work/unpacked/package"
# The commands of one build share a process by the build id of their program (crates/aula-daemon-contract).
cargo run --quiet --locked -p aula-daemon-contract --example build-id -- "$package/aula"
licenses="$package/licenses"
for file in npm-packages-LICENSES.txt typescript-{LICENSE,NOTICE}.txt rust-program-LICENSES.txt rust-std-COPYRIGHT.html \
  third-party-licenses-*.md third-party-licenses/{skia-pathops-NOTICE,rust-crates-LICENSES}-*.txt; do
  # A pattern with no file stays as it is, and is no file.
  compgen -G "$licenses/$file" > /dev/null || { echo "$archive has no license file $file" >&2; exit 1; }
done
for part in "Crate: v8 " "--- v8-LICENSE.txt ---" "--- icu-LICENSE.txt ---"; do
  grep -F -- "$part" "$licenses/rust-program-LICENSES.txt" > /dev/null
done
for inlined in mathjax-full; do
  grep -Fx "Package: $inlined" "$licenses/npm-packages-LICENSES.txt" > /dev/null
done
if [[ "$system" = linux-* ]]; then
  [ -f "$licenses/musl-COPYRIGHT.txt" ]
  # A static program names no loader of the system.
  if readelf --program-headers "$package/aula" | grep INTERP; then exit 1; fi
  bash packages/dev-scripts/program-install-check.sh "$archive"
else
  # The licenses are those of the crates of macOS.
  grep "^Crate: security-framework " "$licenses/rust-program-LICENSES.txt" > /dev/null
  node packages/dev-scripts/mac-program-check.ts "$package/aula"
  [ -x "$package/typescript/tsc" ]
fi
ls -l "$archive" "$package/aula" "$package/typescript/tsc"
