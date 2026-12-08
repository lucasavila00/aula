// The Node bundler: `await using` stops esbuild at the end of the scope, also after an error.
import { expect, test } from "vitest";

import { createNodeBundler } from "./bundler.ts";

test("a build error in the scope of a bundler stops esbuild", async () => {
  let stops = 0;
  const esbuild = {
    build: () => Promise.reject(new Error("the build stopped")),
    stop: () => {
      stops += 1;
      return Promise.resolve();
    },
  };
  const bundle = async (): Promise<void> => {
    await using bundler = createNodeBundler(() => Promise.resolve(esbuild));
    await bundler.build({ entryPoints: ["index.ts"], write: false });
  };
  await expect(bundle()).rejects.toThrow("the build stopped");
  expect(stops).toBe(1);
});
