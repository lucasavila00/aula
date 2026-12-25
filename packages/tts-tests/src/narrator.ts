// The narrator engine of the aula component (crates/aula-voice-tts, the `tts` export of aula-engine), for
// the tests and the scripts: a load from bytes, the options of one call with their defaults, and
// the error message of a failed call.
import { type EngineClient, getEngine } from "aula-engine";

type Load = EngineClient["tts"]["TtsModel"]["load"];

/** A loaded model. */
export type Model = ReturnType<Load>;

/** The options of one call, with plain arrays; each one has a default (`options`). */
export interface Call {
  voice?: number | undefined | null;
  durations?: readonly number[] | undefined | null;
}

/** A model of the engine of the open run from its weight file. */
// diy-ignore-next-line -- the type is the capability bag of getEngine; tts-tests has no @beff/diy dependency
export const load = (capabilities: Parameters<typeof getEngine>[0], ...args: Parameters<Load>): Model =>
  getEngine(capabilities).tts.TtsModel.load(...args);

/** The options of the component for `c`: the default voice. The engine has no speed option. */
export function options(c: Call): Parameters<Model["speak"]>[1] {
  return {
    ...(c.voice == null ? {} : { voice: c.voice }),
    ...(c.durations == null ? {} : { durations: Uint32Array.from(c.durations) }),
  };
}

/** SHA-256 of the output of the optimized build on the fixed inputs of test/adversarial.test.ts.
 * Any change of an output byte changes them. If a change of the engine is meant to change the
 * output, check it against ONNX Runtime first (scripts/compare.ts), then write the new hashes here.
 * crates/aula-voice-tts has the same hashes (its native build gives the same bytes). */
export const GOLDEN: Readonly<{ durations: string; audio: string }> = {
  durations: "36adfec4f5d3dc52f8356928c2d2aa60d5043f79a92c86199853dfd0ba8684ed",
  audio: "dab07fdeea6d51e4e29db2f75c616d657a168869aa49b65649fe084431ac4229",
};

/** `GOLDEN.audio` of a model with the network that samples the pitch (`prosody` "flow"), and of one with the network
 * that samples the lengths too (`durations` "flow"). */
export const GOLDEN_FLOW = [
  [{ prosody: "flow" }, "c18b0cb46081c2bee8c4ca8d5e05e78d227ac5df8506f01fc434508a42b5c033"],
  [{ prosody: "flow", durations: "flow" }, "ecb3a58b15879d09a2ae060dd4e2e7e753d8882e2abbb0b3970ef5a31dbf2bd4"],
] as const;
