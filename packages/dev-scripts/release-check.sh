#!/usr/bin/env bash
# `bash packages/dev-scripts/release-check.sh <tag>`: checks that the checkout can be the release <tag>. It
# needs the history of `origin/main`. publish.yml runs it first: when it fails, nothing is published.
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
for package in aula aula-cli aula-method aula-cloud; do
  version=$(node -p "require('./packages/$package/package.json').version")
  [ "$tag" = "v$version" ] || no "the version of @beff/$package is $version, so its tag is v$version"
done
# A tag that the website made with a release.
releases=$(gh release list --limit 1000 --json tagName --jq '.[].tagName')
if grep -Fx -- "$tag" <<< "$releases" > /dev/null; then no "GitHub has a release of this tag already"; fi
echo "$commit can be the release $tag"
