// The rule of the files of the published npm packages (#956): no package holds a model, voice or music
// file (the CLI and the page load them from their hosts, or from the asset cache).
// pack-sizes-check.ts runs the rule on the tarballs in publish.yml.

/** One file of a tarball: its path and its size. */
export interface PackedFile {
  path: string;
  bytes: number;
}

/** The files of a model, a voice or the music: these come from their hosts, never from npm. */
const HOSTED = /\.(avw|safetensors|onnx|wav|pt|gguf)$/;

/** Why each file of `files` breaks the rule: a hosted kind of file. */
export function packProblems(files: readonly PackedFile[]): string[] {
  const problems: string[] = [];
  for (const { path } of files) {
    if (HOSTED.test(path)) problems.push(`${path}: a model, voice or music file (it loads from its host)`);
  }
  return problems;
}
