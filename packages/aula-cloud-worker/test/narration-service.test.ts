import { expect, test } from "vitest";

import { handleNarration, sentencesOf, takeSentence } from "../src/narration-service.ts";
import { bindingsOf, NO_NETWORK } from "./capabilities.ts";

test("the service speaks only the sentences of the missing cues, each as many times as they have it", async () => {
  const calls: string[] = [];
  const capabilities = {
    ...NO_NETWORK,
    ...bindingsOf({
      AI: {
        run(_model, input) {
          calls.push(input["text"] ?? "");
          return new Response(new Uint8Array([1, 2]), { headers: { "Content-Type": "audio/wav" } });
        },
      },
    }),
  };
  const voice = "cloud-aura2/pandora";
  const cue = (hash: string, plain: string[], sentences: number[]) => ({
    hash,
    voice,
    key: { build: "1", language: "en" as const, words: plain, plain, sentences, sentencePause: 0.5 },
  });
  // Two cues have the sentence "Hello there.". An empty word is a sign with no words of its own.
  const sentences = await sentencesOf([
    cue("a", ["Hello", "", "there.", "Good", "night."], [0, 3]),
    cue("b", ["Hello", "there."], [0]),
  ]);
  const take = async (id: string, text: string): Promise<boolean> => takeSentence(sentences, id, text);
  const ask = async (path: string, text: string): Promise<number> => {
    const request = new Request(`http://narration/${path}`, { method: "POST", body: text });
    return (await handleNarration(capabilities, take, request)).status;
  };
  const speech = `speech?voice=${voice}`;

  expect(await ask(speech, "A sentence of no cue.")).toBe(403);
  expect(await ask(speech, "Hello")).toBe(403);
  expect(await ask("speech?voice=cloud-gemini/kore", "Good night.")).toBe(403);
  expect(await ask("speech", "Good night.")).toBe(403);
  expect(await ask("cues", "Good night.")).toBe(403);
  expect(calls).toEqual([]);

  expect(await ask(speech, "Good night.")).toBe(200);
  expect(await ask(speech, "Good night.")).toBe(403);
  expect(await ask(speech, "Hello there.")).toBe(200);
  expect(await ask(speech, "Hello there.")).toBe(200);
  expect(await ask(speech, "Hello there.")).toBe(403);
  expect(calls).toEqual(["Good night.", "Hello there.", "Hello there."]);
});
