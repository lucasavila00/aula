// `node packages/dev-scripts/mac-program-check.ts <program>` (pack-program.sh): checks on Linux that the aula
// program for macOS is for arm64, that it has a build id, and that its signature is that of its bytes. An Apple CPU starts no program
// without a signature. The linker of Zig makes one with no certificate: a SHA-256 of each page of the file.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const file = process.argv[2];
if (file == null) throw new Error("usage: mac-program-check.ts <program>");
const program = readFileSync(file);

// The header of a Mach-O file of 64 bits (mach-o/loader.h), and the CPU arm64.
if (program.readUInt32LE(0) !== 0xfeedfacf || program.readUInt32LE(4) !== 0x0100000c) {
  throw new Error(`${file} is not a program for macOS on arm64`);
}

/** Where the load command `kind` starts. `name` says what it has. */
function loadCommand(kind: number, name: string): number {
  let at = 32;
  for (let left = program.readUInt32LE(16); left > 0; left -= 1) {
    if (program.readUInt32LE(at) === kind) return at;
    at += program.readUInt32LE(at + 4);
  }
  throw new Error(`${file} has no ${name}`);
}

// LC_UUID. The commands of one build share a process by this id of their program (crates/aula-runtime/src/daemon.rs).
loadCommand(0x1b, "build id");

/** Where the signature starts: LC_CODE_SIGNATURE. */
const signatureStart = program.readUInt32LE(loadCommand(0x1d, "signature") + 8);

// The signature has a list of parts. The first is the CodeDirectory, with the hashes (cs_blobs.h of XNU).
const signature = program.subarray(signatureStart);
const directory = signature.subarray(signature.readUInt32BE(16));
if (signature.readUInt32BE(0) !== 0xfade0cc0 || directory.readUInt32BE(0) !== 0xfade0c02) {
  throw new Error(`${file} has a signature with no CodeDirectory`);
}
const hashes = directory.readUInt32BE(16);
const pages = directory.readUInt32BE(28);
const end = directory.readUInt32BE(32);
const [hashSize, hashType, , pageBits = 0] = directory.subarray(36, 40);
const pageSize = 2 ** pageBits;
if (hashSize !== 32 || hashType !== 2 || end !== signatureStart || pages !== Math.ceil(end / pageSize)) {
  throw new Error(`${file} has a signature that does not hold all of the program with SHA-256`);
}
for (let page = 0; page < pages; page += 1) {
  const bytes = program.subarray(page * pageSize, Math.min((page + 1) * pageSize, end));
  const signed = directory.subarray(hashes + page * 32, hashes + (page + 1) * 32);
  if (!createHash("sha256").update(bytes).digest().equals(signed)) {
    throw new Error(`${file} changed after its signature, at the byte ${page * pageSize}`);
  }
}
