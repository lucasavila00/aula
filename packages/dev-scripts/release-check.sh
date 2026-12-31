#!/usr/bin/env bash
# `bash packages/dev-scripts/release-check.sh <tag>`: checks that the checkout can be the release <tag>. It
# needs the history of `origin/main`, and a GitHub token in GH_TOKEN. publish.yml runs it first: when it fails, nothing is published.
set -euo pipefail

if [ $# -ne 1 ]; then
  echo "usage: release-check.sh <tag>" >&2
  exit 2
fi
tag=$1
cd "$(dirname "$0")/../.."

no() {
  echo "no release $tag: $1" >&2
  exit 1
}

commit=$(git rev-parse HEAD)
git merge-base --is-ancestor "$commit" origin/main || no "the commit $commit is not in main"
packages=$(pnpm list --recursive --depth -1 --json)
for package in @beff/aula @beff/aula-cli @beff/aula-method @beff/aula-voice; do
  version=$(node -p 'JSON.parse(process.argv[1]).find(({ name }) => name === process.argv[2]).version' "$packages" "$package")
  [ "$tag" = "v$version" ] || no "the version of $package is $version, so its tag is v$version"
done
node packages/dev-scripts/release-versions-check.ts before "$tag" || no "the version is not new, or a check failed"
echo "$commit can be the release $tag"
