#!/usr/bin/env bash
# `bash packages/dev-scripts/program-install-check.sh <aula-cli-<system>.tgz>`: packs @beff/aula-cli, installs it
# with the package of the program for this system (pack-program.sh) in an empty folder, and runs `aula --version`.
# pack-program.sh runs it on Linux, and macos-test.yml on a Mac. The checkout needs its player, which `pnpm install`
# builds.
set -euo pipefail

if [ $# -ne 1 ]; then
  echo "usage: program-install-check.sh <aula-cli-<system>.tgz>" >&2
  exit 2
fi
program=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
pnpm --filter @beff/aula-cli build
pnpm --silent --filter @beff/aula-cli pack-published @beff/aula-cli "$work/aula-cli.tgz"
version=$(pnpm --filter @beff/aula-cli exec node -p 'require("./package.json").version')
mkdir "$work/empty"
cd "$work/empty"
echo '{ "private": true }' > package.json
npm install --no-audit --no-fund "$work/aula-cli.tgz" "$program"
[ "$(npx aula --version)" = "$version" ]
[ "$(npx aula --commit)" = "$(git -C "$root" rev-parse HEAD)" ]
echo "$(basename "$program") starts"
