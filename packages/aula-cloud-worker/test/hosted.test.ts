// The mirror of aula's CDN (src/hosted.ts): a key of the manifest is stored at cdn/<key> with its
// full SHA-256 and read from R2 after, a key that the manifest does not have (of a newer aula) gets
// the answer of aula's CDN and is not stored, a key that aula's CDN does not have is refused (the
// route answers 404), and a path that is not a key is not looked up.

import { readFileSync } from "node:fs";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { FetchCapability } from "../src/capabilities.ts";
import { readCdn } from "../src/hosted.ts";
import { bindingsOf } from "./capabilities.ts";

/** A plain fake R2 that keeps its objects. */
class FakeR2 {
  readonly objects = new Map<string, Uint8Array>();

  async get(key: string): Promise<unknown> {
    const bytes = this.objects.get(key);
    return bytes == null ? null : { body: new Response(new Uint8Array(bytes)).body };
  }

  async head(key: string): Promise<unknown> {
    return this.objects.has(key) ? { checksums: {} } : null;
  }

  readonly sha256: string[] = [];

  async put(key: string, value: ReadableStream<Uint8Array>, options: { readonly sha256: string }): Promise<unknown> {
    if (this.objects.has(key)) return null;
    this.sha256.push(options.sha256);
    this.objects.set(key, new Uint8Array(await new Response(value).arrayBuffer()));
    return {};
  }
}

/** A stem of the manifest: its key and its SHA-256. */
const [KEY = "", SHA256 = ""] = (
  readFileSync(new URL("../../../crates/aula-cdn/hosted.tsv", import.meta.url), "utf8")
    .split("\n")
    .find((line) => /^aula-cdn\/\S+-[0-9a-f]{8}\.wav\t/.test(line)) ?? ""
)
  .replace(/^aula-cdn\//, "")
  .split("\t");
/** A key that the manifest does not have. */
const NEWER = "fake/stems/pad-aaaaaaaa.wav";

/** A fake CDN at https://cdn.example that has only KEY and NEWER, and the URLs asked. */
function cdn(): { readonly asked: string[]; readonly capabilities: Capabilities<FetchCapability> } {
  const asked: string[] = [];
  return {
    asked,
    capabilities: Capabilities.create<FetchCapability>({
      http: async (input) => {
        const url = input instanceof Request ? input.url : input.toString();
        asked.push(url);
        if (![KEY, NEWER].some((key) => url === `https://cdn.example/aula-cdn/${key}`))
          return new Response("not found", { status: 404 });
        return new Response(new Response("pad").body);
      },
    }),
  };
}

test("a key of the manifest is stored at cdn/<key> and read from R2 after; another key is not stored", async () => {
  const bucket = new FakeR2();
  const fake = cdn();
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake R2 bucket with the calls that the mirror uses
  const bindings = bindingsOf({ BUNDLES: bucket as unknown as R2Bucket, HOSTED_ORIGIN: "https://cdn.example" });
  const capabilities = Capabilities.merge(bindings, fake.capabilities);
  const text = async (key: string): Promise<string> => {
    const read = await readCdn(capabilities, key);
    if (read == null || "refused" in read) throw new Error(`no file ${key}`);
    return new Response(read.file.body).text();
  };
  expect(await text(KEY)).toBe("pad");
  expect([...bucket.objects.keys()]).toEqual([`cdn/${KEY}`]);
  expect(bucket.sha256).toEqual([SHA256]);
  expect(await text(KEY)).toBe("pad");
  expect(fake.asked).toEqual([`https://cdn.example/aula-cdn/${KEY}`]);

  expect(await text(NEWER)).toBe("pad");
  expect([...bucket.objects.keys()]).toEqual([`cdn/${KEY}`]);

  const refused = async (key: string): Promise<string | null | undefined> => {
    const read = await readCdn(capabilities, key);
    return read != null && "refused" in read ? read.refused.message : null;
  };
  const other = "fake/stems/other-bbbbbbbb.wav";
  expect(await refused(other)).toBe(`https://cdn.example/aula-cdn/${other} gave 404`);
  expect([...bucket.objects.keys()]).toEqual([`cdn/${KEY}`]);
  for (const key of ["", "../x", "a//b", "a/./b"]) expect(await readCdn(capabilities, key)).toBeNull();
});
