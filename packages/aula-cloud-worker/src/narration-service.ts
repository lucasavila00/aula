// The request handler of the narration service of a build (`Narration` of narration-worker.ts):
// the build API of contract 1 between `aula build --narration <url>` and the Worker of
// aula-cloud. The JSON bodies cross a boundary, so Beff parses them with the types of
// aula-cloud-core. `POST /start` checks the contract and the language of the build; its refusal is
// one line, which the Job keeps as the error of the build.

import type { Capabilities } from "@beff/diy";
import { CONTRACT, contractMismatch, type NarrationCuesAnswer, type NarrationVoice, Parsers } from "aula-cloud-core";

import type { FetchCapability } from "./capabilities.ts";
import { CUE_HASH, cueKey, cueVoice, type NarrationEnv, narratorId, speak } from "./narration.ts";
import { once } from "./r2.ts";

/** The largest finished cue that the Worker stores: 50 MB. */
const MAX_CUE_BYTES = 50_000_000;

/** The bucket of the narration service: R2 in a deploy, a plain fake in a test. */
export interface NarrationBucket {
  head(key: string): Promise<unknown>;
  put(
    key: string,
    value: Uint8Array,
    options: { readonly httpMetadata: { readonly contentType: string }; readonly onlyIf: Headers },
  ): Promise<unknown>;
}

/** The environment of the narration service. */
export interface NarrationServiceEnv extends NarrationEnv {
  readonly BUNDLES: NarrationBucket;
}

/** The Durable Object of the build whose narration the service answers: the refusal of its start,
 * its progress and the cues that it expects. */
export interface NarrationBuilder {
  narrationRefused(line: string): Promise<void>;
  narrationCues(cues: readonly string[], missing: readonly string[]): Promise<void>;
  expectsCue(hash: string): Promise<boolean>;
  narratedCue(hash: string): Promise<void>;
}

/** The answer of the narration service to `request`: POST /start, POST /cues, POST /speech,
 * PUT /cue/<hash>, or 403 for anything else. The request bodies and the cue hash are parsed here. */
export async function handleNarration(
  capabilities: Capabilities<FetchCapability>,
  env: NarrationServiceEnv,
  builder: NarrationBuilder,
  request: Request,
): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "POST" && url.pathname === "/start") {
    const parsed = Parsers.NarrationStart.safeParse(await request.json());
    if (!parsed.success) return new Response("give { contract, aula, language }\n", { status: 400 });
    const { contract, aula, language } = parsed.data;
    const own = env.AULA_LANGUAGE;
    const refused =
      contract !== CONTRACT
        ? contractMismatch({ aula, contract })
        : language === own
          ? null
          : `the repository is in ${language}: this install builds repositories in ${String(own)}`;
    if (refused != null) {
      await builder.narrationRefused(refused);
      return new Response(`${refused}\n`, { status: 409 });
    }
    const voice: NarrationVoice = { narrator: narratorId(env), cueVoice: cueVoice(env) };
    return Response.json(voice);
  }
  if (request.method === "POST" && url.pathname === "/cues") {
    const body: unknown = await request.json();
    const parsed = Parsers.NarrationCuesRequest.safeParse(body);
    if (!parsed.success || !parsed.data.cues.every((hash) => CUE_HASH.test(hash))) {
      return new Response("give { cues } with the hash of each cue\n", { status: 400 });
    }
    const { cues } = parsed.data;
    const missing: string[] = [];
    for (const hash of cues) if ((await env.BUNDLES.head(cueKey(hash))) == null) missing.push(hash);
    await builder.narrationCues(cues, missing);
    const answer: NarrationCuesAnswer = { missing };
    return Response.json(answer);
  }
  if (request.method === "POST" && url.pathname === "/speech") {
    const text = await request.text();
    const spoken = await speak(capabilities, env, text);
    if ("failed" in spoken) return new Response(`${spoken.failed}\n`, { status: 502 });
    return new Response(spoken.wav, { headers: { "Content-Type": "audio/wav" } });
  }
  const hash = /^\/cue\/([0-9a-f]{64})$/.exec(url.pathname)?.[1];
  if (request.method === "PUT" && hash != null) {
    if (!(await builder.expectsCue(hash))) {
      return new Response("the build did not ask for this cue\n", { status: 403 });
    }
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length > MAX_CUE_BYTES) return new Response("the cue is too large\n", { status: 413 });
    // R2 is immutable (ADR 33): the Worker writes a cue only when its key is free, and never
    // overwrites it. The model gives other bytes on each call, so when two builds made the same
    // cue at the same time, the first one that R2 stored is the cue of both.
    await env.BUNDLES.put(cueKey(hash), bytes, {
      httpMetadata: { contentType: "application/octet-stream" },
      ...once(),
    });
    await builder.narratedCue(hash);
    return new Response(null, { status: 204 });
  }
  return new Response("the Container may only ask for the narration of the voice of aula-cloud\n", { status: 403 });
}
