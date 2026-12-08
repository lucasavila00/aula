// The size rule of the published npm packages (#956): no package holds a model, voice or music
// file (the CLI and the page load them from their hosts, or from the asset cache), and no file of
// a package is over `MAX_BYTES`, except the few large files of the engine in `ALLOWED`.
// pack-sizes-check.ts runs the rule on the tarballs in publish.yml.

/** One file of a tarball: its path and its size. */
export interface PackedFile {
  path: string;
  bytes: number;
}

/** The largest file of a package, in bytes, unless `ALLOWED` names it. */
export const MAX_BYTES = 5_000_000;

/** The files that can be over `MAX_BYTES`: the engine's WebAssembly (with SIMD), esbuild's
 * WebAssembly (the page bundles a `.zip` project), the G2P tagger of the engine, and the source
 * map of @beff/aula. */
export const ALLOWED: readonly RegExp[] = [
  /\/aula\.core5(-[\w-]+)?\.wasm$/,
  /\/esbuild(-[\w-]+)?\.wasm$/,
  /\/tagger(-[\w-]+)?\.bin$/,
  /\.js\.map$/,
];

/** The files of a model, a voice or the music: these come from their hosts, never from npm. */
const HOSTED = /\.(avw|safetensors|onnx|wav|pt)$/;

/** Why each file of `files` breaks the rule: a hosted kind of file, or a size over `MAX_BYTES`. */
export function packProblems(files: readonly PackedFile[]): string[] {
  const problems: string[] = [];
  for (const { path, bytes } of files) {
    if (HOSTED.test(path)) problems.push(`${path}: a model, voice or music file (it loads from its host)`);
    else if (bytes > MAX_BYTES && !ALLOWED.some((allowed) => allowed.test(path))) {
      problems.push(`${path}: ${String(bytes)} bytes, over ${String(MAX_BYTES)}`);
    }
  }
  return problems;
}
