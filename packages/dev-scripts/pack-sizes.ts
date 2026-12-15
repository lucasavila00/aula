// The size rule of the published npm packages (#956): no package holds a model, voice or music
// file (the CLI and the page load them from their hosts, or from the asset cache), and no file of
// a package is over `MAX_BYTES`, except the few large files of the engine in `ALLOWED`, and no
// package holds the same bytes two times (the CLI's web build reads the engine's files from one
// copy: packages/aula-cli/scripts/share.ts), except the license texts in dist/licenses/: two
// projects can have the same license text (misaki and Phonon's runtime: Apache-2.0).
// pack-sizes-check.ts runs the rule on the tarballs in publish.yml.

/** One file of a tarball: its path, its size and the SHA-256 of its bytes. */
export interface PackedFile {
  path: string;
  bytes: number;
  sha256: string;
}

/** The largest file of a package, in bytes, unless `ALLOWED` names it. */
export const MAX_BYTES = 5_000_000;

/** The files that can be over `MAX_BYTES`: the engine's WebAssembly (with SIMD), the G2P tagger of the engine, the source map
 * of @beff/aula, and the SIMD WebAssembly of Phonon's runtime (one thread and threads, #934; the
 * builds without SIMD are not shipped). */
export const ALLOWED: readonly RegExp[] = [
  /\/aula\.core5(-[\w-]+)?\.wasm$/,
  /\/tagger(-[\w-]+)?\.bin$/,
  /\.js\.map$/,
  /\/phonon_tts_simd_bg(-[\w-]+)?\.wasm$/,
];

/** The files of a model, a voice or the music: these come from their hosts, never from npm. */
const HOSTED = /\.(avw|safetensors|onnx|wav|pt|gguf)$/;

/** The license texts of the third-party projects: each names its project, so two can have the same bytes. */
const LICENSES = /\/dist\/licenses\//;

/** Why each file of `files` breaks the rule: a hosted kind of file, a size over `MAX_BYTES`, or
 * the same bytes as an earlier file (not a license text). */
export function packProblems(files: readonly PackedFile[]): string[] {
  const problems: string[] = [];
  const first = new Map<string, string>();
  for (const { path, bytes, sha256 } of files) {
    if (HOSTED.test(path)) problems.push(`${path}: a model, voice or music file (it loads from its host)`);
    else if (bytes > MAX_BYTES && !ALLOWED.some((allowed) => allowed.test(path))) {
      problems.push(`${path}: ${String(bytes)} bytes, over ${String(MAX_BYTES)}`);
    }
    if (LICENSES.test(path)) continue;
    const kept = first.get(sha256);
    if (kept == null) first.set(sha256, path);
    else problems.push(`${path}: the same bytes as ${kept} (ship each file one time)`);
  }
  return problems;
}
