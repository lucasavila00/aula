// The site store of a build (src/upload.ts): a site over the limit of bytes is refused with 413,
// also when its tar is streamed in chunks with no Content-Length, and a stream that is not a tar
// with 400. Each refusal aborts the upload. The record keeps what the metadata file said, the tar
// keeps no player file, and a video with no page is refused. R2 is immutable (ADR 33): a second
// store of the site of a job keeps it and writes no object.

import { spawnSync } from "node:child_process";
import { mkdir, mkdtempDisposable, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "vitest";

import type { BuildBuilt } from "aula-cloud-core";

import type { Settings } from "../src/env.ts";
import { keptSite, siteId, storeSite, type StoreEnv, type StorePartSession } from "../src/upload.ts";
import { clockAt, NOW } from "./capabilities.ts";

const capabilities = clockAt(() => NOW);

/** The metadata file of a build of one video, `v`, with the player file lite.html. */
const metadata: BuildBuilt = {
  contract: 1,
  aula: "1.2.3",
  result: "built",
  site: { root: "video", series: [{ title: "S", videos: ["v"] }] },
  videos: [{ id: "v", title: "V", description: null, chapters: 1, page: "v/" }],
  player: { files: [{ path: "lite.html", sha256: "0".repeat(64), bytes: 15 }], lite: "lite.html" },
  hosted: [],
  narration: { narrator: "cloud-aura2/pandora", cueVoice: "voice", cueBuild: "build", cueHashes: [] },
  snapshot: { aula: "1.2.3", videos: [] },
  times: { check: 1, narration: 2, site: 3 },
};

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
  const stored = await storeSite(capabilities, body, env, config, "abcdefghijkl", metadata, "0".repeat(64));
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
  const stored = await storeSite(capabilities, body, env, config, "abcdefghijkl", metadata, "0".repeat(64));
  if (stored._tag === "Right") throw new Error("no refusal");
  expect(stored.left.status).toBe(400);
  expect(stored.left.message).toBe("the site is not a tar of the folder of aula site (a header is not ustar)");
  expect(bucket.aborted).toBe(true);
  expect(bucket.keys).toEqual([]);
});

/** A plain fake R2 that keeps its objects and honours `If-None-Match: *`: a put of a key that it
 * has gives null and changes nothing. `writes` counts the objects that it wrote. */
class FakeR2 {
  readonly objects = new Map<string, Uint8Array>();
  writes = 0;

  async head(key: string): Promise<unknown> {
    return this.objects.has(key) ? {} : null;
  }

  async get(key: string): Promise<unknown> {
    const bytes = this.objects.get(key);
    return bytes == null ? null : { json: () => new Response(bytes).json() };
  }

  async put(key: string, value: string, options: { readonly onlyIf: Headers }): Promise<unknown> {
    if (options.onlyIf.get("If-None-Match") === "*" && this.objects.has(key)) return null;
    this.objects.set(key, new TextEncoder().encode(value));
    this.writes += 1;
    return {};
  }

  async delete(): Promise<unknown> {
    throw new Error("R2 is immutable: nothing deletes");
  }

  async createMultipartUpload(key: string): Promise<StorePartSession> {
    const parts: Uint8Array[] = [];
    return {
      uploadPart: async (partNumber: number, value) => {
        parts.push(new Uint8Array(await new Response(value).arrayBuffer()));
        return { partNumber, etag: `part-${String(partNumber)}` };
      },
      complete: async () => {
        this.objects.set(key, new Uint8Array(await new Blob(parts).arrayBuffer()));
        this.writes += 1;
        return {};
      },
      abort: async () => ({}),
    };
  }
}

/** The tar of `dist/` of a build with one video, `v` (with its page when `page`), and the player
 * file lite.html, as the Container sends it. */
async function siteTar(page: boolean): Promise<ReadableStream<Uint8Array>> {
  await using folder = await mkdtempDisposable(join(tmpdir(), "aula-site-"));
  await mkdir(join(folder.path, "v"));
  if (page) await writeFile(join(folder.path, "v/index.html"), "<!doctype html><title>V</title>");
  await writeFile(join(folder.path, "lite.html"), "<!doctype html>");
  const tar = spawnSync("tar", ["-C", folder.path, "-c", "."]);
  if (tar.status !== 0) throw new Error(`tar failed: ${String(tar.stderr)}`);
  return new Response(new Uint8Array(tar.stdout)).body ?? new ReadableStream();
}

test("the site of a job is stored one time: a second store keeps it and writes no object", async () => {
  const job = `finance@${"a".repeat(40)}/build/1`;
  const id = await siteId(job);
  expect(id).toMatch(/^[a-z2-7]{52}$/);
  expect(await siteId(job)).toBe(id);
  // A second job of the same commit has its own site.
  expect(await siteId(`finance@${"a".repeat(40)}/build/2`)).not.toBe(id);
  expect(await siteId(`finance@${"b".repeat(40)}/build/1`)).not.toBe(id);
  const bucket = new FakeR2();
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake R2 bucket with the calls that a site store uses
  const r2 = bucket as unknown as R2Bucket;
  expect(await keptSite(r2, id)).toBeNull();
  const stored = await storeSite(
    capabilities,
    await siteTar(true),
    { BUNDLES: bucket },
    config,
    id,
    metadata,
    "0".repeat(64),
  );
  expect(stored).toEqual({ _tag: "Right", right: { id, videos: ["v"] } });
  expect([...bucket.objects.keys()].toSorted()).toEqual([`sites/${id}.json`, `sites/${id}.tar`]);
  // The record keeps what the metadata file said, and no file of the player.
  const record: unknown = JSON.parse(new TextDecoder().decode(bucket.objects.get(`sites/${id}.json`)));
  expect(record).toMatchObject({
    contract: 1,
    aula: "1.2.3",
    site: metadata.site,
    videos: metadata.videos,
    player: "0".repeat(64),
    lite: "lite.html",
    narration: metadata.narration,
  });
  expect(Object.keys(Object(Reflect.get(Object(record), "files")))).toEqual(["v/index.html"]);
  const writes = bucket.writes;

  // A second store of the job finds the site, and stores none.
  expect(await keptSite(r2, id)).toEqual({ id, videos: ["v"] });
  // A tar with no index is of a store that stopped: R2 never replaces it.
  bucket.objects.delete(`sites/${id}.json`);
  await expect(
    storeSite(capabilities, await siteTar(true), { BUNDLES: bucket }, config, id, metadata, "0".repeat(64)),
  ).rejects.toThrow(`R2 has sites/${id}.tar and no index of it`);
  expect(bucket.writes).toBe(writes);
});

test("a site with no page of a video of the metadata file is refused", async () => {
  const bucket = new FakeR2();
  const stored = await storeSite(
    capabilities,
    await siteTar(false),
    { BUNDLES: bucket },
    config,
    "x",
    metadata,
    "0".repeat(64),
  );
  if (stored._tag === "Right") throw new Error("no refusal");
  expect(stored.left.message).toBe("the site has no page v/index.html of the video v");
  expect(bucket.objects.has("sites/x.json")).toBe(false);
});
