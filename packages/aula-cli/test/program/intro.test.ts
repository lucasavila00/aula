// The intro of a video with a hook (docs/adr/85-item-0-is-the-card.md): chapter 0 has a module, and each command runs it
// as each other chapter. packages/aula-cli/test/estimate.test.ts has the second between the title and the hook.
import * as fs from "node:fs/promises";
import path from "node:path";

import { expect, test } from "vitest";

import { copiedFixture } from "../support/copied-fixture.ts";
import { aula, cachesWith, fixtureJson, NO_PROGRAMS, temporary, writeFiles } from "../support/run.ts";

const newCache = await cachesWith("en");

/** What the test reads of `aula timeline --json`. */
interface Timeline {
  readonly chapters: readonly {
    readonly name: string;
    readonly start: number;
    readonly seconds: number;
    readonly items: readonly { readonly kind: string; readonly seconds: number; readonly text: string }[];
  }[];
  readonly length: { readonly seconds: number; readonly intro: number };
}

test(
  "the hook is between the title and the card of chapter 1, and a change of its module changes the next answer",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using temp = await temporary();
    const cwd = temp.at("project");
    const env = { ...NO_PROGRAMS, AULA_CACHE: await newCache(temp.at("cache")) };
    await copiedFixture("video-intro", cwd, path.join(cwd, "shared/example-kit"));
    const theme = 'export { method as default } from "@beff/aula-method";\n';
    await writeFiles(cwd, { "aula.json": fixtureJson("video-intro", {}), "theme.ts": theme });
    const run = (...args: string[]) =>
      aula([...args, "--video", "video-intro"], { cwd, out: temp.at("out"), input: "", env });
    const timeline = async (): Promise<Timeline> => JSON.parse((await run("timeline", "--json")).stdout);

    const first = await timeline();
    expect(first.chapters.map(({ name }) => name)).toEqual(["intro", "the-vault", "the-door"]);
    const [intro, vault] = first.chapters;
    expect(intro?.items.map(({ kind }) => kind)).toEqual(["paragraph", "say", "show", "say", "show"]);
    expect(vault?.start).toBe(intro?.seconds);
    expect(first.length.intro).toBe(intro?.seconds);

    const check = await run("check");
    expect(check.stdout).not.toContain("no-intro");
    const hook = path.join(cwd, "intro.ts");
    const text = await fs.readFile(hook, "utf8");
    await fs.writeFile(hook, text.replace("and still close in one day.", "and close in a day."));
    const next = await timeline();
    expect(next.chapters[0]?.items[1]?.text).toBe("A bank can own more than it owes, and close in a day.");
    expect(next.length.intro).toBeLessThan(first.length.intro);

    // The next check reads the new sentence too.
    expect(check.stdout).not.toContain("intro.ts");
    const long = `and close in a day${" after one more day".repeat(10)}.`;
    await fs.writeFile(hook, text.replace("and still close in one day.", long));
    const again = await run("check");
    expect(again.stdout).toMatch(/intro\.ts\n +\d+:\d+ error\[sentence-too-long\]/);
  },
);
