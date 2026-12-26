// The files of the releases of aula-voice that the tests read besides the hosted weight files: the
// raw model (`model.safetensors` and `config.json`, pinned in aula-voice). The tests get each file
// with the product's download (`hostedFiles` of aula-voice/program, #1530): from the release into
// the asset cache, checked by its SHA-256.

import { getEngine, type HostedFile } from "aula-engine";
import { aulaVoiceUrl, type ModelFile } from "aula-voice";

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
