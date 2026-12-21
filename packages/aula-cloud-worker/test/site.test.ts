// The index of a site in R2, its ranged reads and Range requests (src/site.ts): a plain fake
// bucket. The end-to-end test of the media origin is packages/web-tests/tests/cloud.spec.ts.

import { expect, test } from "vitest";

import { byteRange, fileBody, readSite } from "../src/site.ts";
import { bindingsOf } from "./capabilities.ts";

const encoder = new TextEncoder();

/** A plain fake bucket whose `get` serves a range of an object. */
function bucketWith(objects: Readonly<Record<string, Uint8Array>>) {
  let gets = 0;
  const bucket = {
    getCount: () => gets,
    async get(
      key: string,
      options?:
        | { readonly range?: { readonly offset: number; readonly length: number } | null | undefined }
        | null
        | undefined,
    ) {
      gets += 1;
      const data = objects[key];
      if (data == null) return null;
      const bytes =
        options?.range == null
          ? data
          : data.subarray(options.range.offset, options.range.offset + options.range.length);
      return {
        body: new Response(bytes).body,
        json: () => new Response(bytes).json(),
      };
    },
  };
  return { bucket, getCount: bucket.getCount };
}

test("byteRange: no range, a sub-range, an open end, a suffix, and an unsatisfiable range", () => {
  expect(byteRange(null, 300)).toEqual({ kind: "full", offset: 0, length: 300 });
  expect(byteRange("bytes=10-19", 300)).toEqual({ kind: "partial", offset: 10, length: 10, start: 10, end: 19 });
  expect(byteRange("bytes=290-", 300)).toEqual({ kind: "partial", offset: 290, length: 10, start: 290, end: 299 });
  expect(byteRange("bytes=-10", 300)).toEqual({ kind: "partial", offset: 290, length: 10, start: 290, end: 299 });
  expect(byteRange("bytes=0-999", 300)).toEqual({ kind: "partial", offset: 0, length: 300, start: 0, end: 299 });
  expect(byteRange("bytes=300-", 300)).toEqual({ kind: "unsatisfiable" });
  expect(byteRange("bytes=20-10", 300)).toEqual({ kind: "unsatisfiable" });
  expect(byteRange("bytes=-0", 300)).toEqual({ kind: "unsatisfiable" });
  expect(byteRange("bytes=0-", 0)).toEqual({ kind: "unsatisfiable" });
  expect(byteRange("bytes=0-1,4-5", 300)).toEqual({ kind: "full", offset: 0, length: 300 });
});

test("readSite keeps the record in memory, and fileBody serves a sub-range of the tar", async () => {
  const json = encoder.encode(JSON.stringify({ aula: "1.2.3", title: "A video", chapters: 2 }));
  const tar = Uint8Array.from({ length: 500 }, (_, at) => at % 256);
  tar.set(json, 100);
  const file = { offset: 100, size: json.length, type: "application/json" };
  const record = {
    aula: "1.2.3",
    player: "0".repeat(64),
    lite: "lite.html",
    files: { "v/aula-bundle-0a1b2c3d.json": file },
  };
  const { bucket, getCount } = bucketWith({
    "sites/abc.json": encoder.encode(JSON.stringify(record)),
    "sites/abc.tar": tar,
  });
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake R2 bucket with the get that a site uses
  const r2 = bucket as unknown as R2Bucket;
  const capabilities = bindingsOf({ BUNDLES: r2 });
  const site = await readSite(capabilities, "abc");
  expect(site).toMatchObject({ id: "abc", aula: "1.2.3", lite: "lite.html" });
  if (site == null) throw new Error("no site");
  expect(await readSite(capabilities, "abc")).toBe(site);
  expect(getCount()).toBe(1);
  expect(await readSite(capabilities, "missing")).toBeNull();

  const full = await fileBody(capabilities, site, "v/aula-bundle-0a1b2c3d.json", null);
  expect(full?.status).toBe(200);
  expect(await full?.arrayBuffer()).toEqual(tar.subarray(100, 100 + json.length).buffer);
  expect(full?.headers.get("content-type")).toBe("application/json");

  const part = await fileBody(capabilities, site, "v/aula-bundle-0a1b2c3d.json", "bytes=10-19");
  expect(part?.status).toBe(206);
  expect(part?.headers.get("content-range")).toBe(`bytes 10-19/${String(json.length)}`);
  expect(new Uint8Array((await part?.arrayBuffer()) ?? [])).toEqual(tar.subarray(110, 120));

  const refused = await fileBody(capabilities, site, "v/aula-bundle-0a1b2c3d.json", `bytes=${String(json.length)}-`);
  expect(refused?.status).toBe(416);
  expect(refused?.headers.get("content-range")).toBe(`bytes */${String(json.length)}`);
  expect(await fileBody(capabilities, site, "missing", null)).toBeNull();
});
