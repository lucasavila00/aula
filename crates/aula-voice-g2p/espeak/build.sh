#!/usr/bin/env bash
# Builds espeak.wasm: eSpeak NG 1.52.0 as a WebAssembly component (wit/espeak.wit), with the data
# files of British English in memory. misaki's eSpeak fallback calls it; aula-engine is composed
# with it. The output is committed: aula's normal build does not run this script.
#
# Everything is pinned by SHA-256: wasi-sdk (the C compiler and libc), wasm-tools, binaryen
# (wasm-opt), the eSpeak NG source (tag 1.52.0) and the data files of espeakng-loader 0.2.4, the
# eSpeak NG build that Python misaki uses (through phonemizer-fork). Run it again: the output must
# have the SHA-256 in espeak.wasm.sha256 (`./build.sh --check`).
#
# Only the text-to-phonemes side of eSpeak NG is built: no sound output, Klatt, speech player,
# MBROLA, sonic or async. The en data is the files that phonemizing British English opens.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="${AULA_ESPEAK_WORK:-$HERE/.work}"
mkdir -p "$WORK/dl"

fetch() { # name url sha256
  local path="$WORK/dl/$1"
  if [ ! -f "$path" ] || ! echo "$3  $path" | sha256sum -c --quiet - 2>/dev/null; then
    curl -sSfL -o "$path.part" "$2"
    mv "$path.part" "$path"
  fi
  echo "$3  $path" | sha256sum -c --quiet -
}

fetch wasi-sdk.tar.gz \
  https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-34/wasi-sdk-34.0-x86_64-linux.tar.gz \
  b761e3a0721dbae9c09a0059e5fdb2bf917d1b4a8a7b430fb3b5aafb0984b2c4
fetch wasm-tools.tar.gz \
  https://github.com/bytecodealliance/wasm-tools/releases/download/v1.263.0/wasm-tools-1.263.0-x86_64-linux.tar.gz \
  21c036c1740a0552124c79c6e2170cb61c5b016005671a6d5bc06cf642165431
fetch binaryen.tar.gz \
  https://github.com/WebAssembly/binaryen/releases/download/version_133/binaryen-version_133-x86_64-linux.tar.gz \
  2dc9c7813f5375db93d96ead4b78222fcc3e2677bbb832297af4797782a37489
fetch espeak-ng.tar.gz \
  https://github.com/espeak-ng/espeak-ng/archive/4870adfa25b1a32b4361592f1be8a40337c58d6c.tar.gz \
  cd83f84c4e495f281ac14e919aecf2834306ec1ea1b498de8ef6000f3a0f90de
fetch espeakng_loader.whl \
  https://files.pythonhosted.org/packages/de/1e/25ec5ab07528c0fbb215a61800a38eca05c8a99445515a02d7fa5debcb32/espeakng_loader-0.2.4-py3-none-manylinux_2_17_x86_64.manylinux2014_x86_64.whl \
  08721baf27d13d461f6be6eed9a65277e70d68234ff484fd8b9897b222cdcb6d

rm -rf "$WORK/sdk" "$WORK/tools" "$WORK/src" "$WORK/build"
mkdir -p "$WORK/sdk" "$WORK/tools/wasm-tools" "$WORK/tools/binaryen" "$WORK/src" "$WORK/build/data"
tar -xzf "$WORK/dl/wasi-sdk.tar.gz" -C "$WORK/sdk" --strip-components=1
tar -xzf "$WORK/dl/wasm-tools.tar.gz" -C "$WORK/tools/wasm-tools" --strip-components=1
tar -xzf "$WORK/dl/binaryen.tar.gz" -C "$WORK/tools/binaryen" --strip-components=1
tar -xzf "$WORK/dl/espeak-ng.tar.gz" -C "$WORK/src" --strip-components=1
WASM_TOOLS="$WORK/tools/wasm-tools/wasm-tools"
WASM_OPT="$WORK/tools/binaryen/bin/wasm-opt"

# The data files (data.sha256), from the wheel: what phonemizing British English reads. That is
# the phoneme tables, the English dictionary, the voice files (eSpeak NG lists them all), and the
# dictionaries of the languages that it switches to for a word in another script (the alphabets
# of tr_languages.c): el hy hi bn pa gu ta te kn ml si ka ko. files.inc embeds them (vfs.c).
(cd "$WORK/build" && python3 -I -c '
import os, sys, zipfile
names = [line.rstrip("\n").split("  ", 1)[1] for line in open(sys.argv[2], encoding="utf-8")]
with zipfile.ZipFile(sys.argv[1]) as wheel, open("files.inc", "w") as inc:
    for i, name in enumerate(names):
        data = wheel.read("espeakng_loader/espeak-ng-data/" + name)
        assert data, name + " is empty: fmemopen needs a size of at least 1"
        path = os.path.join("data", name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        open(path, "wb").write(data)
        inc.write(f"static const unsigned char file{i}[{len(data)}] = {{\n")
        inc.write(f"#embed \"{path}\"\n}};\n")
    inc.write("static const struct file files[] = {\n")
    for i, name in enumerate(names):
        size = len(wheel.read("espeakng_loader/espeak-ng-data/" + name))
        inc.write(f"    {{ROOT \"/{name}\", file{i}, {size}}},\n")
    inc.write("};\n")
' "$WORK/dl/espeakng_loader.whl" "$HERE/data.sha256")
(cd "$WORK/build/data" && sha256sum -c --quiet "$HERE/data.sha256")

# config.h of the text-only build (src/libespeak-ng/config.h.in).
mkdir -p "$WORK/build/include"
cat > "$WORK/build/include/config.h" <<'EOF'
#define HAVE_MKSTEMP 0
#define USE_ASYNC 0
#define USE_KLATT 0
#define USE_LIBPCAUDIO 0
#define USE_LIBSONIC 0
#define USE_MBROLA 0
#define USE_SPEECHPLAYER 0
#define PACKAGE_VERSION "1.52.0"
EOF

SRC="$WORK/src/src"
ESPEAK_SOURCES="common mnemonics error ieee80 compiledata compiledict dictionary encoding intonation langopts
  numbers phoneme phonemelist readclause setlengths soundicon spect ssml synthdata synthesize tr_languages
  translate translateword voices wavegen speech espeak_api"
UCD_SOURCES="case categories ctype proplist scripts tostring"
CC="$WORK/sdk/bin/clang"
CFLAGS=(--target=wasm32-wasip1 --sysroot="$WORK/sdk/share/wasi-sysroot" -Os -g0 -std=gnu11
  -ffile-prefix-map="$WORK"=. -fno-exceptions -fwrapv -ffunction-sections -fdata-sections
  -D_WASI_EMULATED_SIGNAL -DLIBESPEAK_NG_EXPORT=1 '-DPATH_ESPEAK_DATA="/espeak-ng-data"'
  -I"$WORK/build/include" -I"$SRC/include" -I"$SRC/ucd-tools/src/include" -I"$SRC/libespeak-ng"
  -Wno-everything)
OBJECTS=()
for name in $ESPEAK_SOURCES; do
  "$CC" "${CFLAGS[@]}" -include "$HERE/vfs.h" -c "$SRC/libespeak-ng/$name.c" -o "$WORK/build/$name.o"
  OBJECTS+=("$WORK/build/$name.o")
done
for name in $UCD_SOURCES; do
  "$CC" "${CFLAGS[@]}" -c "$SRC/ucd-tools/src/$name.c" -o "$WORK/build/ucd-$name.o"
  OBJECTS+=("$WORK/build/ucd-$name.o")
done
(cd "$WORK/build" && "$CC" "${CFLAGS[@]}" -I"$WORK/build" -c "$HERE/vfs.c" -o vfs.o)
"$CC" "${CFLAGS[@]}" -c "$HERE/aula_espeak.c" -o "$WORK/build/aula_espeak.o"
OBJECTS+=("$WORK/build/vfs.o" "$WORK/build/aula_espeak.o")

"$CC" "${CFLAGS[@]}" -nostartfiles -Wl,--no-entry -Wl,--gc-sections -Wl,--strip-all \
  "${OBJECTS[@]}" -lwasi-emulated-signal -o "$WORK/build/core.wasm"
"$WASM_OPT" -Oz --enable-bulk-memory --enable-sign-ext --enable-nontrapping-float-to-int \
  --enable-mutable-globals "$WORK/build/core.wasm" -o "$WORK/build/core.opt.wasm"

# The core module's WASI imports are only reached on paths that the text-to-phonemes call does
# not take (or only print to stderr): stub.wat answers them with no effect, so the component
# imports nothing and runs in a browser with no WASI host.
"$WASM_TOOLS" parse "$HERE/stub.wat" -o "$WORK/build/stub.wasm"
"$WASM_TOOLS" component embed "$HERE/wit" --world espeak-ng "$WORK/build/core.opt.wasm" -o "$WORK/build/embedded.wasm"
"$WASM_TOOLS" component new "$WORK/build/embedded.wasm" \
  --adapt wasi_snapshot_preview1="$WORK/build/stub.wasm" -o "$WORK/build/espeak.wasm"
"$WASM_TOOLS" validate "$WORK/build/espeak.wasm"
if "$WASM_TOOLS" component wit "$WORK/build/espeak.wasm" | grep -q '^ *import'; then
  echo "espeak.wasm has imports:" >&2
  "$WASM_TOOLS" component wit "$WORK/build/espeak.wasm" >&2
  exit 1
fi

if [ "${1:-}" = "--check" ]; then
  (cd "$WORK/build" && sha256sum -c "$HERE/espeak.wasm.sha256")
else
  cp "$WORK/build/espeak.wasm" "$HERE/espeak.wasm"
  (cd "$HERE" && sha256sum espeak.wasm > espeak.wasm.sha256)
  cat "$HERE/espeak.wasm.sha256"
fi
