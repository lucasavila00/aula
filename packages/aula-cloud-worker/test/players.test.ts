// The player of an aula version from npm into R2 (src/players.ts): a plain fake bucket and fetch.
// The end-to-end test of the Worker is packages/web-tests/tests/cloud.spec.ts.

import { expect, test } from "vitest";

import { ensurePlayer, type Fetch, type PlayerEnv } from "../src/players.ts";

const encoder = new TextEncoder();

const hex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

async function sha256(bytes: Uint8Array): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((all, part) => all + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** A ustar header for a file: readTar reads the name, size, type and magic. */
function header(name: string, size: number): Uint8Array {
  const out = new Uint8Array(512);
  out.set(encoder.encode(name).subarray(0, 100), 0);
  out.set(encoder.encode(size.toString(8).padStart(11, "0")), 124);
  out[156] = "0".charCodeAt(0);
  out.set(encoder.encode("ustar\0"), 257);
  return out;
}

/** A tar of `files` (package/... paths), as `npm pack` makes one. */
function tar(files: Readonly<Record<string, string>>): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const [name, text] of Object.entries(files)) {
    const bytes = encoder.encode(text);
    parts.push(header(name, bytes.length), bytes, new Uint8Array((512 - (bytes.length % 512)) % 512));
  }
  parts.push(new Uint8Array(1024));
  return concat(parts);
}

async function gzip(bytes: Uint8Array): Promise<ArrayBuffer> {
  const body = new Response(bytes).body;
  if (body == null) throw new Error("no body");
  const compressed = body.pipeThrough(new CompressionStream("gzip"));
  return await new Response(compressed).arrayBuffer();
}

class FakeBucket {
  readonly objects = new Map<string, Uint8Array>();
  readonly puts: string[] = [];

  async head(key: string): Promise<unknown> {
    return this.objects.has(key) ? {} : null;
  }

  async put(key: string, value: ArrayBuffer | ArrayBufferView | string | ReadableStream<Uint8Array>): Promise<unknown> {
    let bytes: Uint8Array;
    if (typeof value === "string") bytes = encoder.encode(value);
    else if (value instanceof ReadableStream) bytes = new Uint8Array(await new Response(value).arrayBuffer());
    else if (value instanceof ArrayBuffer) bytes = new Uint8Array(value);
    else bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    this.objects.set(key, bytes);
    this.puts.push(key);
    return {};
  }

  async delete(key: string): Promise<unknown> {
    this.objects.delete(key);
    return {};
  }
}

test("the first player() gets the package from npm, stores it in R2, copies hosted files, and the second does nothing", async () => {
  const hosted = encoder.encode("hosted bytes");
  const hostedSha = await sha256(hosted);
  const manifest = {
    format: 1,
    aula: "1.2.3",
    hosted: { en: [{ url: "https://aula.example/hosted/model.bin", name: "model.bin", sha256: hostedSha }] },
  };
  const packageBytes = await gzip(
    tar({
      "package/assets/app.js": "console.log('player');",
      "package/isolation.js": "self.addEventListener('fetch', () => {});",
      "package/aula-player.json": JSON.stringify(manifest),
    }),
  );
  const asked: string[] = [];
  const get: Fetch = async (url) => {
    asked.push(url);
    if (url === "https://registry.npmjs.org/@beff/aula-player/-/aula-player-1.2.3.tgz") {
      return new Response(packageBytes);
    }
    if (url === "https://aula.example/hosted/model.bin") return new Response(hosted);
    return new Response("not found", { status: 404 });
  };
  const bucket = new FakeBucket();
  const env: PlayerEnv = { BUNDLES: bucket, AULA_LANGUAGE: "en" };

  expect(await ensurePlayer(env, "1.2.3", get)).toBe("players/1.2.3/");
  expect(asked).toEqual([
    "https://registry.npmjs.org/@beff/aula-player/-/aula-player-1.2.3.tgz",
    "https://aula.example/hosted/model.bin",
  ]);
  expect(bucket.puts).toEqual([
    "players/1.2.3/assets/app.js",
    "players/1.2.3/isolation.js",
    `hosted/${hostedSha}/model.bin`,
    "players/1.2.3/aula-player.json",
  ]);
  expect(bucket.objects.get("players/1.2.3/assets/app.js")).toEqual(encoder.encode("console.log('player');"));
  expect(bucket.objects.get(`hosted/${hostedSha}/model.bin`)).toEqual(hosted);
  expect(new TextDecoder().decode(bucket.objects.get("players/1.2.3/aula-player.json"))).toBe(JSON.stringify(manifest));

  expect(await ensurePlayer(env, "1.2.3", get)).toBe("players/1.2.3/");
  expect(asked).toHaveLength(2);
  expect(bucket.puts).toHaveLength(4);
});

test("player() skips a hosted file that R2 has, and refuses a version that npm does not have", async () => {
  const hosted = encoder.encode("already here");
  const hostedSha = await sha256(hosted);
  const manifest = {
    format: 1,
    aula: "1.2.3",
    hosted: { en: [{ url: "https://aula.example/hosted/model.bin", name: "model.bin", sha256: hostedSha }] },
  };
  const packageBytes = await gzip(
    tar({
      "package/aula-player.json": JSON.stringify(manifest),
      "package/isolation.js": "isolation",
    }),
  );
  const bucket = new FakeBucket();
  await bucket.put(`hosted/${hostedSha}/model.bin`, hosted);
  const asked: string[] = [];
  const get: Fetch = async (url) => {
    asked.push(url);
    if (url.endsWith("/aula-player-1.2.3.tgz")) return new Response(packageBytes);
    return new Response("not found", { status: 404 });
  };
  const env: PlayerEnv = {
    BUNDLES: bucket,
    AULA_LANGUAGE: "en",
    PLAYER_REGISTRY: "http://127.0.0.1:9999/",
  };
  expect(await ensurePlayer(env, "1.2.3", get)).toBe("players/1.2.3/");
  expect(asked).toEqual(["http://127.0.0.1:9999/@beff/aula-player/-/aula-player-1.2.3.tgz"]);

  await expect(ensurePlayer(env, "9.9.9", get)).rejects.toThrow("no player for aula 9.9.9");
  expect(bucket.objects.has("players/9.9.9/aula-player.json")).toBe(false);
  expect(asked.at(-1)).toBe("http://127.0.0.1:9999/@beff/aula-player/-/aula-player-9.9.9.tgz");
});
