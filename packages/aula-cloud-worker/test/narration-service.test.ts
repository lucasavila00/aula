// The request parsing of the narration service (src/narration-service.ts) and the protocol of
// contract 1: GET /voice, GET /narrator, POST /cues with the Beff type of aula-cloud-core, POST /speech and
// PUT /cue/<hash>.

import { expect, test } from "vitest";

import { Parsers as CloudParsers } from "aula-cloud-core";

import type { NarrationBuilder, NarrationBucket, NarrationServiceEnv } from "../src/narration-service.ts";
import { handleNarration } from "../src/narration-service.ts";
import { cueKey } from "../src/narration.ts";
import { NO_NETWORK } from "./capabilities.ts";

/** A fake bucket: `has` are the cue hashes whose key it has, and `puts` records each put. */
function bucket(has: readonly string[]): NarrationBucket & { puts: { key: string; bytes: Uint8Array }[] } {
  const puts: { key: string; bytes: Uint8Array }[] = [];
  return {
    puts,
    head: async (key) => (has.some((hash) => key === cueKey(hash)) ? {} : null),
    put: async (key, bytes) => {
      puts.push({ key, bytes });
      return {};
    },
  };
}

/** A fake builder: records the cues it was asked for and whether it expects each cue. */
function builder(expected: readonly string[]): NarrationBuilder & {
  asked: { build: string; cues: readonly string[]; missing: readonly string[] }[];
  narrated: string[];
} {
  const asked: { build: string; cues: readonly string[]; missing: readonly string[] }[] = [];
  const narrated: string[] = [];
  return {
    asked,
    narrated,
    narrationCues: async (build, cues, missing) => {
      asked.push({ build, cues, missing });
    },
    expectsCue: async (hash) => expected.includes(hash),
    narratedCue: async (hash) => {
      narrated.push(hash);
    },
  };
}

/** A WAV file of 16-bit mono PCM at `rate`. */
function wav(samples: readonly number[], rate: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(out.buffer);
  const ascii = (at: number, text: string): void => {
    for (let i = 0; i < text.length; i++) out[at + i] = text.charCodeAt(i);
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, samples[i] ?? 0, true);
  return out;
}

/** The narration environment of `language` with fake `AI`, and `bundles` as the bucket. */
function env(
  language: string,
  bundles: NarrationBucket & { puts: { key: string; bytes: Uint8Array }[] },
): NarrationServiceEnv & {
  calls: { text: string; speaker: string | null | undefined }[];
} {
  const calls: { text: string; speaker: string | null | undefined }[] = [];
  return {
    AULA_LANGUAGE: language,
    calls,
    BUNDLES: bundles,
    AI: {
      run(_model, input) {
        calls.push({ text: input["text"] ?? "", speaker: input["speaker"] ?? input["voice"] });
        return new Response(wav([0, 800, -800, 0], 48_000), { headers: { "Content-Type": "audio/wav" } });
      },
    },
  };
}

const HASH = "a".repeat(64);
const OTHER = "b".repeat(64);

test("GET /voice answers the voice of the cue keys of the language of the install", async () => {
  const response = await handleNarration(
    NO_NETWORK,
    env("en", bucket([])),
    builder([]),
    new Request("http://narration/voice"),
  );
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("cloud-aura2/pandora:@cf/deepgram/aura-2-en:pandora");
  expect(
    (await handleNarration(NO_NETWORK, env("es", bucket([])), builder([]), new Request("http://narration/voice")))
      .status,
  ).toBe(200);
});

test("GET /narrator answers the voice id of the language of the install", async () => {
  const response = await handleNarration(
    NO_NETWORK,
    env("es", bucket([])),
    builder([]),
    new Request("http://narration/narrator"),
  );
  expect(await response.text()).toBe("cloud-aura2/aquila");
});

test("POST /cues parses { build, cues } with the Beff type, gives the missing hashes and records the build", async () => {
  const service = env("en", bucket([HASH]));
  const made = builder([]);
  const response = await handleNarration(
    NO_NETWORK,
    service,
    made,
    new Request("http://narration/cues", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ build: "the build", cues: [HASH, OTHER] }),
    }),
  );
  expect(response.status).toBe(200);
  const value: unknown = await response.json();
  const parsed = CloudParsers.NarrationCuesAnswer.safeParse(value);
  expect(parsed.success).toBe(true);
  if (!parsed.success) throw new Error("the answer is not a NarrationCuesAnswer");
  expect(parsed.data).toEqual({ missing: [OTHER] });
  expect(made.asked).toEqual([{ build: "the build", cues: [HASH, OTHER], missing: [OTHER] }]);
});

test("POST /cues refuses a body that is not a cues request or has a hash that is not a cue hash", async () => {
  const bodies = [
    JSON.stringify({}),
    JSON.stringify({ build: 1, cues: [] }),
    JSON.stringify({ build: "x", cues: "no" }),
    JSON.stringify({ build: "x", cues: ["not-a-hash"] }),
  ];
  for (const body of bodies) {
    const made = builder([]);
    const response = await handleNarration(
      NO_NETWORK,
      env("en", bucket([])),
      made,
      new Request("http://narration/cues", { method: "POST", body }),
    );
    expect(response.status).toBe(400);
    expect(made.asked).toEqual([]);
  }
});

test("POST /speech speaks the sentence through Cloudflare AI and answers the WAV file of the model", async () => {
  const service = env("en", bucket([]));
  const response = await handleNarration(
    NO_NETWORK,
    service,
    builder([]),
    new Request("http://narration/speech", { method: "POST", body: "Hello." }),
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("audio/wav");
  expect(service.calls).toEqual([{ text: "Hello.", speaker: "pandora" }]);
  const bytes = new Uint8Array(await response.arrayBuffer());
  expect(bytes).toEqual(wav([0, 800, -800, 0], 48_000));
});

test("PUT /cue/<hash> stores a cue only when the build asked for it, and records it", async () => {
  const bundles = bucket([]);
  const service = env("en", bundles);
  const refused = await handleNarration(
    NO_NETWORK,
    service,
    builder([]),
    new Request(`http://narration/cue/${HASH}`, { method: "PUT", body: new Uint8Array([1, 2, 3]) }),
  );
  expect(refused.status).toBe(403);

  const made = builder([HASH]);
  const bytes = new Uint8Array([1, 2, 3]);
  const stored = await handleNarration(
    NO_NETWORK,
    service,
    made,
    new Request(`http://narration/cue/${HASH}`, { method: "PUT", body: bytes }),
  );
  expect(stored.status).toBe(204);
  expect(bundles.puts).toEqual([{ key: cueKey(HASH), bytes }]);
  expect(made.narrated).toEqual([HASH]);
  expect(
    (
      await handleNarration(
        NO_NETWORK,
        service,
        made,
        new Request("http://narration/cue/not-a-hash", { method: "PUT", body: bytes }),
      )
    ).status,
  ).toBe(403);
});
