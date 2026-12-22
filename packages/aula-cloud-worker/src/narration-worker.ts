// The Worker entrypoints of the narration of the voice of aula-cloud (narration.ts): the service in the
// Container (`Narration`), and the `AI` binding of `aula-cloud wrangler --dev` (`DevAI`).

import { WorkerEntrypoint } from "cloudflare:workers";

import { create } from "./capabilities.ts";
import { pcmWav, RATE } from "./narration.ts";
import { handleNarration } from "./narration-service.ts";
import type { Env } from "./env.ts";

/** The tone of `DevAI`: 60 ms for each character of the text. */
const DEV_MS_PER_CHARACTER = 60;
/** The word that makes `DevAI` fail, for the test of a failed call. */
const DEV_FAIL = /xyzzy/i;

/** The input of `DevAI.run`: the text and the speaker (the field `speaker` of Aura-2, or `voice`
 * of Gemini). */
interface DevAIInput {
  readonly text: string;
  readonly speaker?: string | null | undefined;
  readonly voice?: string | null | undefined;
}

/** The speech service of the Container of `pipeline` (http://narration/, narration-service.ts). The
 * Pipeline counts the sentences that its Container can ask for. */
export class Narration extends WorkerEntrypoint<Env, { pipeline: string }> {
  private readonly capabilities = create(this.env);

  override async fetch(request: Request): Promise<Response> {
    const pipeline = this.env.PIPELINE.getByName(this.ctx.props.pipeline);
    return await handleNarration(
      this.capabilities,
      async (voice, text) => await pipeline.takeSentence(voice, text),
      request,
    );
  }
}

/** The `AI` binding of `aula-cloud wrangler --dev`: `run()` answers a tone as a WAV data URL, and
 * logs each call (`aula-cloud dev AI call`). A text with the word `xyzzy` fails. */
export class DevAI extends WorkerEntrypoint<Env> {
  run(model: string, input: DevAIInput): { readonly audio: string } {
    const speaker = input.speaker ?? input.voice;
    console.log(JSON.stringify({ message: "aula-cloud dev AI call", model, speaker, input, text: input.text }));
    if (DEV_FAIL.test(input.text)) throw new Error(`the dev AI fails the text "${input.text}"`);
    const count = Math.round((RATE * DEV_MS_PER_CHARACTER * input.text.length) / 1000);
    const pcm = new Uint8Array(count * 2);
    const view = new DataView(pcm.buffer);
    for (let i = 0; i < count; i++) {
      // A tone of 220 Hz that rises and falls with each character, so the warp has a shape to follow.
      const envelope = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / ((RATE * DEV_MS_PER_CHARACTER) / 1000));
      view.setInt16(i * 2, Math.round(8000 * envelope * Math.sin((2 * Math.PI * 220 * i) / RATE)), true);
    }
    const wav = pcmWav(pcm, RATE);
    let binary = "";
    for (const byte of wav) binary += String.fromCharCode(byte);
    return { audio: `data:audio/wav;base64,${btoa(binary)}` };
  }
}
