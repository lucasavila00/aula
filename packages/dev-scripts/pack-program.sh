#!/usr/bin/env bash
# `bash packages/dev-scripts/pack-program.sh <folder>`: builds the aula program of a release for
# the system that it runs on (`pnpm build:aula`), and packs it into <folder> as
# aula-<version>-<linux-x64|linux-arm64|macos-arm64>.tar.gz. The archive has
# the program, aula-<version>, and the folder aula-<version>-licenses with the licenses of all that is in
# the program (program-licenses.ts). Then it checks these licenses, unpacks the program as a person does, and starts it.
# .github/workflows/program.yml runs it on each system.
set -euo pipefail

if [ $# -ne 1 ]; then
  echo "usage: pack-program.sh <folder>" >&2
  exit 2
fi
mkdir -p "$1"
out=$(cd "$1" && pwd)
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"

case "$(uname -sm)" in
  "Linux x86_64") system=linux-x64 ;;
  "Linux aarch64") system=linux-arm64 ;;
  "Darwin arm64") system=macos-arm64 ;;
  *)
    echo "pack-program.sh: aula has no program for $(uname -sm)" >&2
    exit 1
    ;;
esac

pnpm build:aula

version=$(node -p 'require("./packages/aula-cli/package.json").version')
name="aula-$version"
archive="$out/$name-$system.tar.gz"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/pack" "$work/install"
install -m 755 target/aula "$work/pack/$name"
node packages/dev-scripts/program-licenses.ts "$work/pack/$name-licenses"
# COPYFILE_DISABLE: the tar of macOS adds no file with the attributes of the program.
COPYFILE_DISABLE=1 tar -czf "$archive" -C "$work/pack" "$name" "$name-licenses"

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
fi
# An Apple CPU starts no program without a signature. The linker makes one with no certificate.
if [ "$system" = macos-arm64 ]; then codesign --verify --strict --verbose "$program"; fi
[ "$("$program" --commit)" = "$(git rev-parse HEAD)" ]
[ "$("$program" --version)" = "$version" ]
ls -l "$archive" "$program"
echo "$name-$system starts"
