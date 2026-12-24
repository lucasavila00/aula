#!/usr/bin/env bash
# `bash packages/dev-scripts/together.sh "<command>" "<command>"…`: runs the commands at the same time, each in a
# shell of its own at the root of the repository. Then it prints the output of each one, in their order, with its time. All the
# commands run to their end. When one fails, the script fails. CI runs it (.github/workflows/ci.yml, the job `lint`).
set -euo pipefail

cd "$(dirname "$0")/../.."
logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT
pids=()
for i in $(seq "$#"); do
  (
    code=0
    bash -euo pipefail -c "${!i}" > "$logs/$i" 2>&1 || code=$?
    echo "== exit $code after $SECONDS s" >> "$logs/$i"
    exit "$code"
  ) &
  pids+=($!)
done
failed=0
for i in $(seq "$#"); do
  wait "${pids[i - 1]}" || failed=1
  printf '\n== %s\n' "${!i}"
  cat "$logs/$i"
done
exit "$failed"
