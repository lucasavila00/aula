import { expect, test } from "vitest";
import { handleNarration } from "../src/narration-service.ts";
import { bindingsOf, NO_NETWORK } from "./capabilities.ts";

test("the service permits only POST speech for the step's host voices", async () => {
  const calls: string[] = [];
  const capabilities = {
    ...NO_NETWORK,
    ...bindingsOf({
      AI: {
        run(model) {
          calls.push(model);
          return new Response(new Uint8Array([1, 2]), { headers: { "Content-Type": "audio/wav" } });
        },
      },
    }),
  };
  const voice = "cloud-aura2/pandora";
  for (const path of ["start", "cues", "cue/abc", "speech", "speech?voice=cloud-gemini/kore"]) {
    const result = await handleNarration(
      capabilities,
      [voice],
      new Request("http://narration/" + path, { method: "POST" }),
    );
    expect(result.status).toBe(403);
  }
  expect(calls).toEqual([]);
  const result = await handleNarration(
    capabilities,
    [voice],
    new Request("http://narration/speech?voice=" + voice, { method: "POST", body: "Hello" }),
  );
  expect(result.status).toBe(200);
  expect(calls).toEqual(["@cf/deepgram/aura-2-en"]);
});
