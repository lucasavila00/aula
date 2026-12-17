// The files of the releases of aula-voice that the tests read besides the hosted weight files: the
// raw model (`model.safetensors` and `config.json`, pinned in aula-voice) and its ONNX
// export, the reference of the engine in test/release.test.ts and test/audio-path.test.ts. aula
// does not use the ONNX export, so it is pinned here. The tests get each file with the product's
// download (`pinnedFiles` of aula-voice/node, #1530): from the release into the asset
// cache, checked by its SHA-256.

import { assetPath, type PinnedFile } from "aula-engine";
import { aulaVoiceUrl, type ModelFile } from "aula-voice";

/** The release's ONNX export of the float32 weights (aula-voice, the release of
 * `AULA_VOICE_RELEASE`). */
export const AULA_VOICE_ONNX: ModelFile = {
  path: "model.onnx",
  bytes: 34_576_910,
  sha256: "0b57a5bf9b3280101efd6adfe454b626b92b2cdde2cbfc6a33db34d6c190258a",
};

/** The pt-BR release's ONNX export (#1429, `AULA_VOICE_RELEASE_PT`). */
export const AULA_VOICE_ONNX_PT: ModelFile = {
  path: "model.onnx",
  bytes: 34_576_910,
  sha256: "979c10773352395359ddaa0206ca4dc132913b30f7bd0e9f3cb30180797a054a",
};

/** The Spanish release's ONNX export (#1418, `AULA_VOICE_RELEASE_ES`). */
export const AULA_VOICE_ONNX_ES: ModelFile = {
  path: "model.onnx",
  bytes: 34_576_910,
  sha256: "91b953558e87c7403bf311e4d0ec17c03b58eb3ec1ec782294866dc594a27d16",
};

/** `file` of the release `release` as a pinned file: its URL in the release, kept in the asset
 * cache at `<sha256>/<file>`. */
export const releaseFile = (file: ModelFile, release: string): PinnedFile => ({
  path: assetPath(file),
  url: aulaVoiceUrl(file, release),
  bytes: file.bytes,
  sha256: file.sha256,
});
