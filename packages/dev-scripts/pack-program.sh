#!/usr/bin/env bash
# `bash packages/dev-scripts/pack-program.sh <folder>`: builds the aula program of a release for the
# system that it runs on (`pnpm build:aula`), and packs it into <folder> as
# aula-<version>-<linux|macos>-<x64|arm64>.tar.gz, with one file in it: aula-<version>. Then it unpacks
# the program as a person does, and starts it. programs.yml runs it on each system.
# The oldest systems that the program runs on:
# - Linux with glibc 2.28. A program needs the glibc of the system that builds it or a newer one, so the
#   build runs in a container with that glibc (manylinux_2_28), with the Node, pnpm and Rust of this
#   machine.
# - macOS 13, as the library of V8.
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
  "Linux x86_64")
    system=linux-x64
    image=quay.io/pypa/manylinux_2_28_x86_64:2026.12.19-1@sha256:70ef1f19865cfe172f19bc340a8937d119f29a00822803ae3f1880a6e5ae4de7
    ;;
  "Linux aarch64")
    system=linux-arm64
    image=quay.io/pypa/manylinux_2_28_aarch64:2026.12.19-1@sha256:1f465d74b21124b939ef162897c89b92d97d287e3e82480618edd5a9ae5126a6
    ;;
  "Darwin x86_64") system=macos-x64 ;;
  "Darwin arm64") system=macos-arm64 ;;
  *)
    echo "pack-program.sh: aula has no program for $(uname -sm)" >&2
    exit 1
    ;;
esac

# Its own folder: the other builds of this machine have the glibc or the macOS of the machine.
export CARGO_TARGET_DIR="$root/target/pack"
case "$system" in
  linux-*)
    node=$(dirname "$(dirname "$(realpath "$(command -v node)")")")
    # CI: no sccache in the container (packages/aula-engine/scripts/cargo-env.ts).
    # shellcheck disable=SC2016 # the shell of the container expands its own PATH
    docker run --rm --user "$(id -u):$(id -g)" --entrypoint sh --workdir "$root" \
      --volume "$HOME:$HOME" --volume "$node:$node:ro" --volume "$root:$root" \
      --env CI=1 --env HOME --env CARGO_TARGET_DIR --env RUSTY_V8_ARCHIVE --env AULA_COMMIT_SHA \
      "$image" -c 'PATH="$PATH:$1" exec pnpm build:aula' sh "$PATH"
    ;;
  macos-*) MACOSX_DEPLOYMENT_TARGET=13.0 pnpm build:aula ;;
esac

version=$(node -p 'require("./packages/aula-cli/package.json").version')
name="aula-$version"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/pack" "$work/install"
install -m 755 "$CARGO_TARGET_DIR/release/aula" "$work/pack/$name"
# COPYFILE_DISABLE: the tar of macOS adds no file with the attributes of the program.
COPYFILE_DISABLE=1 tar -czf "$out/$name-$system.tar.gz" -C "$work/pack" "$name"

tar -xzf "$out/$name-$system.tar.gz" -C "$work/install"
[ "$(ls "$work/install")" = "$name" ]
program="$work/install/$name"
# An Apple CPU starts no program without a signature. The linker makes one with no certificate.
if [ "$system" = macos-arm64 ]; then codesign --verify --strict --verbose "$program"; fi
[ "$("$program" --commit)" = "$(git rev-parse HEAD)" ]
[ "$("$program" --version)" = "$version" ]
ls -l "$out/$name-$system.tar.gz" "$program"
echo "$name-$system starts"
