// The files of the releases of aula-voice that the tests read besides the hosted weight files: the
// raw model (`model.safetensors` and `config.json`, pinned in aula-voice) and its ONNX
// export, the reference of the engine in test/release.test.ts and test/audio-path.test.ts. aula
// does not use the ONNX export, so it is pinned here. The tests get each file with the product's
// download (`hostedFiles` of aula-voice/program, #1530): from the release into the asset
// cache, checked by its SHA-256.

import { getEngine, type HostedFile } from "aula-engine";
import { aulaVoiceUrl, type ModelFile } from "aula-voice";

/** The release's ONNX export of the float32 weights (aula-voice, the release of
 * `AULA_VOICE_RELEASE`). */
export const AULA_VOICE_ONNX: ModelFile = {
  name: "model.onnx",
  bytes: 34_578_539,
  sha256: "8b939b7efbb12502a1abfb737a0d82d1e3a4035aca34a3b1726ee41be7652303",
};

/** The pt-BR release's ONNX export (#1429, `AULA_VOICE_RELEASE_PT`). */
export const AULA_VOICE_ONNX_PT: ModelFile = {
  name: "model.onnx",
  bytes: 34_576_910,
  sha256: "979c10773352395359ddaa0206ca4dc132913b30f7bd0e9f3cb30180797a054a",
};

/** The Spanish release's ONNX export (#1418, `AULA_VOICE_RELEASE_ES`). */
export const AULA_VOICE_ONNX_ES: ModelFile = {
  name: "model.onnx",
  bytes: 34_576_910,
  sha256: "91b953558e87c7403bf311e4d0ec17c03b58eb3ec1ec782294866dc594a27d16",
};

/** The tensor of the graph with the spectrum that the model asks for: `TtsOutput.spectrum`. */
export const ONNX_SPECTRUM = "/Cast_6_output_0";

/** A protobuf field with bytes. */
const field = (id: number, body: readonly number[]): number[] => [(id << 3) | 2, body.length, ...body];

/** The graph `onnx` with the output `ONNX_SPECTRUM` too. A protobuf message that is appended to
 * another adds its values to it, so this appends a model that has only the output. */
export function withSpectrum(onnx: Uint8Array): Uint8Array {
  const name = field(1, [...new TextEncoder().encode(ONNX_SPECTRUM)]);
  // ModelProto.graph (7), GraphProto.output (12), ValueInfoProto.name (1).
  return Uint8Array.from([...onnx, ...field(7, field(12, name))]);
}

/** `file` of the release `release`: kept in the asset cache at its place (`hosted-files` of the
 * engine), downloaded from the release, which serves it by its name. */
export function releaseFile(
  // diy-ignore-next-line -- the type is the capability bag of getEngine; tts-tests has no @beff/diy dependency
  capabilities: Parameters<typeof getEngine>[0],
  file: ModelFile,
  release: string,
): HostedFile {
  const [kept] = getEngine(capabilities).site.hostedFiles(
    [{ host: "", name: file.name, bytes: file.bytes, sha256: file.sha256 }],
    undefined,
  );
  if (kept == null) throw new Error(`no place for ${file.name}`);
  return { ...kept, url: aulaVoiceUrl(file, release) };
}
