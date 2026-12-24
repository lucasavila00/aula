// The errors of a wrong command, `aula check --snapshot` with `aula diff`, and the cache of the cues. check.test.ts has
// the findings of a repository. The two files run at the same time.
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { assetCache } from "aula-voice/program";
import { expect, test } from "vitest";

import { copiedFixture } from "../copied-fixture.ts";
import { aula, NO_PROGRAMS, type Ran, ROOT, said, temporary, writeFiles } from "./run.ts";
import { aulaJson, CHAPTER, NO_THEME, ONE_CHAPTER, videoModule, writtenRepository } from "./written.ts";

const FINDINGS = path.join(ROOT, "packages/aula-cli/test/fixtures/findings");

test(
  "a wrong repository or a wrong argument stops the command with its fix",
  { tags: ["program"], timeout: 120_000 },
  async () => {
    await using wrong = await writtenRepository({
      "none/readme.txt": "",
      "no-entry/aula.json": aulaJson({}),
      "no-theme/aula.json": aulaJson({ theme: "my-kit" }),
      "no-theme/index.ts": videoModule("one", { head: "", fields: "", chapters: "" }),
      "language/aula.json": aulaJson({ language: "fr" }),
      "extra/aula.json": aulaJson({ extra: 1 }),
      "cloud/aula.json": aulaJson({ cloud: "videos.example.com" }),
      "not-entry/aula.json": aulaJson({}),
      "not-entry/theme.ts": NO_THEME,
      "not-entry/index.ts": 'export default { title: "Not a video" };\n',
      "no-default-entry/aula.json": aulaJson({}),
      "no-default-entry/theme.ts": NO_THEME,
      "no-default-entry/index.ts": "export const video = {};\n",
      "no-default-theme/aula.json": aulaJson({}),
      "no-default-theme/theme.ts": "export const theme = {};\n",
      "no-default-theme/index.ts": videoModule("one", { head: "", fields: "", chapters: "" }),
      "not-theme/aula.json": aulaJson({}),
      "not-theme/theme.ts": "export default 3;\n",
      "not-theme/index.ts": videoModule("one", { head: "", fields: "", chapters: "" }),
    });
    const lines = async (...args: string[]): Promise<string> =>
      `$ aula ${args.join(" ")}\n${said(await wrong.run(args))}`;
    const inFindings = ["--repository", path.relative(wrong.cwd, FINDINGS)];
    const texts: string[] = [];
    const folders = ["none", "no-entry", "no-theme", "language", "extra", "cloud", "not-entry"];
    for (const folder of [...folders, "no-default-entry", "no-default-theme", "not-theme"])
      texts.push(await lines("check", "--repository", folder));
    for (const args of [
      ["check", "1"],
      ["check", "--video", "nobody"],
      ["export", "out/a.mov", "--video", "notes"],
      ["export", "out/a.mp4", "--video", "notes", "--voice", "nobody"],
      ["tokens"],
      ["tokens", "--language", "fr"],
      ["tokens", "--language", "en", "--video", "notes"],
      ["tokens", "--language", "en", "1"],
      ["tokens", "1"],
      ["tokens", "9", "--video", "notes"],
    ])
      texts.push((await lines(...args, ...inFindings)).replaceAll(path.relative(wrong.cwd, FINDINGS), "<findings>"));
    // An open move stops an export before the narration.
    const fixtures = path.relative(wrong.cwd, path.join(ROOT, "fixtures"));
    texts.push(
      (await lines("export", "out/a.mp4", "--video", "first-video-draft", "--repository", fixtures)).replaceAll(
        fixtures,
        "<fixtures>",
      ),
    );
    await expect(texts.join("\n").replaceAll(wrong.cwd, "<repository>")).toMatchFileSnapshot(
      "__snapshots__/wrong-commands.txt",
    );
  },
);

test(
  "check --snapshot and diff show the chapters that a change touches",
  { tags: ["program"], timeout: 120_000 },
  async () => {
    await using temp = await temporary();
    const cwd = temp.at("repository");
    await copiedFixture("image-scene", cwd, path.join(cwd, "shared/example-kit"));
    await writeFiles(cwd, { "aula.json": aulaJson({}), "theme.ts": NO_THEME });
    const run = (args: readonly string[]): Promise<Ran> =>
      aula(args, { cwd, out: temp.at("out"), input: "", env: NO_PROGRAMS });
    const snapshot = async (name: string): Promise<string> => {
      const file = temp.at(`${name}.json`);
      expect(await run(["check", "--snapshot", file])).toMatchObject({ code: 0, stderr: "" });
      return file;
    };
    const edit = async (file: string, from: string, to: string): Promise<void> => {
      const text = await fs.readFile(path.join(cwd, file), "utf8");
      expect(text).toContain(from);
      await fs.writeFile(path.join(cwd, file), text.replace(from, to));
    };
    const zooms = "a-picture-that-zooms.ts";

    const first = await snapshot("first");
    // A new line changes no byte of the snapshot.
    await edit(zooms, "", "\n");
    expect(await fs.readFile(await snapshot("line"), "utf8")).toBe(await fs.readFile(first, "utf8"));

    /** What `diff` gives for the video between `first` and now: its head, and what changed in each chapter. */
    const changes = async (name: string): Promise<unknown> => {
      const { code, stdout } = await run(["diff", first, await snapshot(name)]);
      expect(code).toBe(0);
      const { videos }: { videos: { head: unknown; chapters: Record<string, unknown>[] }[] } = JSON.parse(stdout);
      return videos.map(({ head, chapters }) => ({
        head,
        chapters: chapters.map((c) => [c["state"], c["narration"], c["picture"]]),
      }));
    };
    await edit(zooms, "Two copies of one logo appear.", "Two copies of one logo fade in.");
    await fs.copyFile(path.join(ROOT, "fixtures/embed-clip/samples/tone.png"), path.join(cwd, "pictures/photo.png"));
    expect(await changes("say-and-picture")).toMatchInlineSnapshot(`
      [
        {
          "chapters": [
            [
              "changed",
              false,
              true,
            ],
            [
              "changed",
              true,
              false,
            ],
          ],
          "head": "same",
        },
      ]
    `);
    await edit("shared/example-kit/palette.ts", 'export const BG = "#11151B";', 'export const BG = "#20242A";');
    expect(await changes("colour")).toMatchInlineSnapshot(`
      [
        {
          "chapters": [
            [
              "changed",
              false,
              true,
            ],
            [
              "changed",
              true,
              true,
            ],
          ],
          "head": "changed",
        },
      ]
    `);
    expect(JSON.parse((await run(["diff", first])).stdout)).toMatchObject({
      videos: [{ id: "image-scene", state: "new" }],
    });

    await edit("pictures-in-a-scene.ts", '"./pictures/photo.png"', '"./pictures/gone.png"');
    const failed = await run(["check", "--snapshot", temp.at("failed.json")]);
    expect(failed.code).toBe(1);
    await expect(fs.stat(temp.at("failed.json"))).rejects.toThrow("ENOENT");
    expect((await run(["diff", path.join(cwd, zooms)])).stderr).toContain("error[wrong-argument]");
  },
);

test("the times of the cues stay in the asset cache", { tags: ["program"], timeout: 120_000 }, async () => {
  await using one = await writtenRepository({
    "aula.json": aulaJson({}),
    "theme.ts": NO_THEME,
    "index.ts": videoModule("one", ONE_CHAPTER),
    "chapter.ts": CHAPTER,
  });
  // The voice comes from the cache of this machine, and the cues are new.
  const cache = one.at("cache");
  await fs.mkdir(cache);
  const kept = assetCache(process.env, os.homedir());
  for (const name of await fs.readdir(kept))
    if (name !== "cues") await fs.symlink(path.join(kept, name), path.join(cache, name));
  const timeline = (): Promise<Ran> =>
    aula(["timeline"], { cwd: one.cwd, out: one.out, input: "", env: { AULA_CACHE: cache, ...NO_PROGRAMS } });
  const entries = async (): Promise<string[]> => (await fs.readdir(path.join(cache, "cues"))).toSorted();

  const first = await timeline();
  expect(first.code).toBe(0);
  const before = await entries();
  expect(await timeline()).toEqual(first);
  expect(await entries()).toEqual(before);

  await one.write({ "chapter.ts": CHAPTER.replace("draws a square", "draws a blue square") });
  expect((await timeline()).stdout).not.toBe(first.stdout);
  const after = await entries();
  expect(after).toHaveLength(before.length + 1);

  // An entry that is not whole is an error with its path: its times are not used.
  const [changed = ""] = after.filter((name) => !before.includes(name));
  await fs.writeFile(path.join(cache, "cues", changed), '{"_tag": "Ri');
  expect(await timeline()).toMatchObject({ code: 1, stderr: expect.stringContaining(changed) });
});
