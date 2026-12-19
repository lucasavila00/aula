// The site store of a build (src/upload.ts): a site over the limit of bytes is refused with 413,
// also when its tar is streamed in chunks with no Content-Length.

import { expect, test } from "vitest";

import type { Settings } from "../src/env.ts";
import { storeSite, type StoreEnv, type StorePartSession } from "../src/upload.ts";

const config: Settings = {
  app: new URL("https://videos.example.com"),
  media: new URL("https://media.example.com"),
  issuer: "https://issuer.example.com",
  clientId: "aula-cloud",
  clientSecret: "client secret",
  maxBytes: 2_000_000,
  language: "en",
  limits: {
    buildsPerPersonPerHour: 20,
    buildsAtOnce: 4,
    tokensPerPersonPerHour: 30,
    toolCallsPerPersonPerHour: 600,
  },
};

class FakeBucket {
  readonly keys: string[] = [];
  aborted = false;

  async head(key: string): Promise<unknown> {
    return this.keys.includes(key) ? {} : null;
  }

  async put(key: string): Promise<unknown> {
    this.keys.push(key);
    return {};
  }

  async delete(keys: string | string[]): Promise<unknown> {
    for (const key of Array.isArray(keys) ? keys : [keys]) {
      const at = this.keys.indexOf(key);
      if (at >= 0) this.keys.splice(at, 1);
    }
    return {};
  }

  async createMultipartUpload(): Promise<StorePartSession> {
    return {
      uploadPart: async (partNumber: number) => ({ partNumber, etag: `part-${String(partNumber)}` }),
      complete: async () => ({}),
      abort: async () => {
        this.aborted = true;
        return {};
      },
    };
  }
}

test("a site over the limit is refused with 413", async () => {
  const bucket = new FakeBucket();
  const env: StoreEnv = { BUNDLES: bucket, AULA_LANGUAGE: "en" };
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(1_200_000));
      controller.enqueue(new Uint8Array(1_200_000));
      controller.close();
    },
  });
  const stored = await storeSite(body, env, config, "abcdefghijkl", null);
  expect("refused" in stored && stored.refused.status).toBe(413);
  if (!("refused" in stored)) throw new Error("no refusal");
  expect(stored.refused.message).toBe("the site is larger than 2 MB");
  expect(bucket.aborted).toBe(true);
  expect(bucket.keys).toEqual([]);
});
