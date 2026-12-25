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
  bytes: 38_929_100,
  sha256: "6907141bae4b616fbc3cec89be4893fb691a0560685557af575d569a658baeb8",
};

/** The pt-BR release's ONNX export (`AULA_VOICE_RELEASE_PT`). */
export const AULA_VOICE_ONNX_PT: ModelFile = {
  name: "model.onnx",
  bytes: 34_580_229,
  sha256: "88e7eba9654cb7aaec76a163a97be457ff3d6c90325a687d5aa51734623874bd",
};

/** The Spanish release's ONNX export (`AULA_VOICE_RELEASE_ES`). */
export const AULA_VOICE_ONNX_ES: ModelFile = {
  name: "model.onnx",
  bytes: 34_580_229,
  sha256: "24dd1c3fad1a50b2ed7ffdccdbc03aa5847675481c02f7b20133f7c9a7d21ded",
};

/** The tensor of the graph with the spectrum that the model asks for: `TtsOutput.spectrum`. */
export const ONNX_SPECTRUM = "/out/Add_output_0";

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
