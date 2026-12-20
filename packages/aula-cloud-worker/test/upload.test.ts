// The site store of a build (src/upload.ts): a site over the limit of bytes is refused with 413,
// also when its tar is streamed in chunks with no Content-Length, and a stream that is not a tar
// with 400. Each refusal aborts the upload.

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
  const env: StoreEnv = { BUNDLES: bucket };
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(1_200_000));
      controller.enqueue(new Uint8Array(1_200_000));
      controller.close();
    },
  });
  const stored = await storeSite(body, env, config, "abcdefghijkl", null, "0".repeat(64));
  if (stored._tag === "Right") throw new Error("no refusal");
  expect(stored.left.status).toBe(413);
  expect(stored.left.message).toBe("the site is larger than 2 MB");
  expect(bucket.aborted).toBe(true);
  expect(bucket.keys).toEqual([]);
});

test("a site that is not a tar is refused with 400", async () => {
  const bucket = new FakeBucket();
  const env: StoreEnv = { BUNDLES: bucket };
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(512).fill(1));
      controller.close();
    },
  });
  const stored = await storeSite(body, env, config, "abcdefghijkl", null, "0".repeat(64));
  if (stored._tag === "Right") throw new Error("no refusal");
  expect(stored.left.status).toBe(400);
  expect(stored.left.message).toBe("the site is not a tar of the folder of aula site (a header is not ustar)");
  expect(bucket.aborted).toBe(true);
  expect(bucket.keys).toEqual([]);
});
