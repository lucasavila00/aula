#!/usr/bin/env bash
# `bash packages/dev-scripts/pack-program.sh <linux-x64|linux-arm64|macos-arm64> <folder>`: builds the aula
# program of a release for that system (`pnpm build:aula`), and packs it into <folder> as
# aula-<version>-<system>.tar.gz. Linux x64 builds linux-x64 and macos-arm64, and Linux arm64 builds linux-arm64.
# The archive has the program, aula-<version>, and the folder aula-<version>-licenses with the licenses of all
# that is in the program (program-licenses.ts). Then it unpacks the archive as a person does, checks these
# licenses, and starts the program. Linux cannot start the program for macOS: it checks the CPU and the
# signature (mac-program-check.ts), and a Mac of CI starts it.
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
  macos-arm64) target=aarch64-apple-darwin ;;
  *)
    echo "pack-program.sh: aula has no program for $system" >&2
    exit 1
    ;;
esac

pnpm build:aula "$target"

version=$(node -p 'require("./packages/aula-cli/package.json").version')
name="aula-$version"
archive="$out/$name-$system.tar.gz"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/pack" "$work/install"
install -m 755 "target/$target/release/aula" "$work/pack/$name"
node packages/dev-scripts/program-licenses.ts "$target" "$work/pack/$name-licenses"
tar -czf "$archive" -C "$work/pack" "$name" "$name-licenses"

tar -xzf "$archive" -C "$work/install"
[ "$(ls "$work/install")" = "$name"$'\n'"$name-licenses" ]
licenses="$work/install/$name-licenses"
for file in aula-LICENSE.txt npm-packages-LICENSES.txt rust-program-LICENSES.txt rust-std-COPYRIGHT.html \
  third-party-licenses-*.md third-party-licenses/{espeak-ng-COPYING,skia-pathops-NOTICE,misaki-LICENSE,spacy-LICENSE,rust-crates-LICENSES}-*.txt; do
  # A pattern with no file stays as it is, and is no file.
  compgen -G "$licenses/$file" > /dev/null || { echo "$archive has no license file $file" >&2; exit 1; }
done
for part in "Crate: v8 " "--- v8-LICENSE.txt ---" "--- icu-LICENSE.txt ---"; do
  grep -F -- "$part" "$licenses/rust-program-LICENSES.txt" > /dev/null
done
for package in esbuild-wasm mathjax-full phonon-tts; do
  grep -Fx "Package: $package" "$licenses/npm-packages-LICENSES.txt" > /dev/null
done
program="$work/install/$name"
if [[ "$system" = linux-* ]]; then
  [ -f "$licenses/musl-COPYRIGHT.txt" ]
  # A static program names no loader of the system.
  if readelf --program-headers "$program" | grep INTERP; then exit 1; fi
  [ "$("$program" --commit)" = "$(git rev-parse HEAD)" ]
  [ "$("$program" --version)" = "$version" ]
  echo "$name-$system starts"
else
  # The licenses are those of the crates of macOS.
  grep "^Crate: security-framework " "$licenses/rust-program-LICENSES.txt" > /dev/null
  node packages/dev-scripts/mac-program-check.ts "$program"
fi
ls -l "$archive" "$program"
