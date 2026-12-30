// Each story file loads. A story parses its data as the app does, so data that is older than the contract fails here:
// the build of the Storybook does not run the stories.
import { globSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "vitest";

const SRC = join(import.meta.dirname, "../src");

// The first file loads all the pages of the web app.
test.each(globSync("**/*.stories.tsx", { cwd: SRC }).toSorted())("%s loads", { timeout: 10_000 }, async (file) => {
  const { default: meta }: { default: { title: string } } = await import(join(SRC, file));
  expect(meta.title).not.toBe("");
});
