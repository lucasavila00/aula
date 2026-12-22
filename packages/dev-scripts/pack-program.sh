#!/usr/bin/env bash
# `bash packages/dev-scripts/pack-program.sh <folder>`: builds the aula program of a release for the
# system that it runs on (`pnpm build:aula`), and packs it into <folder> as
# aula-<version>-<linux|macos>-<x64|arm64>.tar.gz, with one file in it: aula-<version>. Then it unpacks
# the program as a person does, and starts it.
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
  "Darwin x86_64") system=macos-x64 ;;
  "Darwin arm64") system=macos-arm64 ;;
  *)
    echo "pack-program.sh: aula has no program for $(uname -sm)" >&2
    exit 1
    ;;
esac

pnpm build:aula

version=$(node -p 'require("./packages/aula-cli/package.json").version')
name="aula-$version"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/pack" "$work/install"
install -m 755 target/aula "$work/pack/$name"
# COPYFILE_DISABLE: the tar of macOS adds no file with the attributes of the program.
COPYFILE_DISABLE=1 tar -czf "$out/$name-$system.tar.gz" -C "$work/pack" "$name"

tar -xzf "$out/$name-$system.tar.gz" -C "$work/install"
[ "$(ls "$work/install")" = "$name" ]
program="$work/install/$name"
# A static program names no loader of the system.
if [[ "$system" = linux-* ]] && readelf --program-headers "$program" | grep INTERP; then exit 1; fi
# An Apple CPU starts no program without a signature. The linker makes one with no certificate.
if [ "$system" = macos-arm64 ]; then codesign --verify --strict --verbose "$program"; fi
[ "$("$program" --commit)" = "$(git rev-parse HEAD)" ]
[ "$("$program" --version)" = "$version" ]
ls -l "$out/$name-$system.tar.gz" "$program"
echo "$name-$system starts"
