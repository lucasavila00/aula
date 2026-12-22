#!/usr/bin/env bash
# `bash packages/dev-scripts/pack-program.sh <folder>`: builds the aula program of a release
# (`pnpm build:aula`), and packs it into <folder> as aula-<version>-linux-x64.tar.gz, with one file in it:
# aula-<version>. Then it unpacks the program as a person does, and starts it.
# .github/workflows/program.yml runs it.
set -euo pipefail

if [ $# -ne 1 ]; then
  echo "usage: pack-program.sh <folder>" >&2
  exit 2
fi
mkdir -p "$1"
out=$(cd "$1" && pwd)
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"

pnpm build:aula

version=$(node -p 'require("./packages/aula-cli/package.json").version')
name="aula-$version"
archive="$out/$name-linux-x64.tar.gz"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/pack" "$work/install"
install -m 755 target/aula "$work/pack/$name"
tar -czf "$archive" -C "$work/pack" "$name"

tar -xzf "$archive" -C "$work/install"
[ "$(ls "$work/install")" = "$name" ]
program="$work/install/$name"
# A static program names no loader of the system.
if readelf --program-headers "$program" | grep INTERP; then exit 1; fi
[ "$("$program" --commit)" = "$(git rev-parse HEAD)" ]
[ "$("$program" --version)" = "$version" ]
ls -l "$archive" "$program"
echo "$name starts"
