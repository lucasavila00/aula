// The upload of a site of `aula site` (src/upload.ts): an upload over the limit of bytes is
// refused with 413, also when it is streamed in chunks with no Content-Length.

import { expect, test } from "vitest";

import type { Settings } from "../src/env.ts";
import { signToken } from "../src/token.ts";
import { receive, type UploadEnv, type UploadPartSession } from "../src/upload.ts";

const SECRET = "the upload secret of the test";

const config: Settings = {
  app: new URL("https://videos.example.com"),
  media: new URL("https://media.example.com"),
  issuer: "https://issuer.example.com",
  clientId: "aula-cloud",
  clientSecret: "client secret",
  secret: SECRET,
  maxBytes: 2_000_000,
  language: "en",
  visibility: "public",
};

class FakeBucket {
  readonly keys: string[] = [];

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

  async createMultipartUpload(): Promise<UploadPartSession> {
    return {
      uploadPart: async (partNumber: number) => ({ partNumber, etag: `part-${String(partNumber)}` }),
      complete: async () => ({}),
      abort: async () => ({}),
    };
  }
}

test("an upload over the limit is refused with 413 with no Content-Length", async () => {
  const bucket = new FakeBucket();
  const env: UploadEnv = { BUNDLES: bucket, AULA_LANGUAGE: "en" };
  const id = "abcdefghijkl";
  const token = await signToken(SECRET, { id, exp: 4_000_000_000 });
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(1_200_000));
      controller.enqueue(new Uint8Array(1_200_000));
      controller.close();
    },
  });
  const request = new Request(`${config.app.origin}/upload/${token}`, {
    method: "POST",
    body,
    duplex: "half",
  } as RequestInit);
  expect(request.headers.get("content-length")).toBeNull();
  const answer = await receive(request, env, config, token);
  expect(answer.status).toBe(413);
  expect(await answer.text()).toBe("the upload is larger than 2 MB\n");
  expect(bucket.keys).toEqual([`used/${id}`]);
});
