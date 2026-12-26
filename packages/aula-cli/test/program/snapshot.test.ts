// The errors of a wrong command, the snapshot of a build for a server, and the cache of the times. check.test.ts has
// the findings of a repository. The two files run at the same time. The tests of crates/aula-site have the other errors
// of the fields of aula.json.
import * as fs from "node:fs/promises";
import path from "node:path";

import type { BuildBuilt, SnapshotVideo } from "aula-engine/contract";
import { expect, test } from "vitest";

import { copiedFixture } from "../copied-fixture.ts";
import { aula, cachesWith, NO_PROGRAMS, type Ran, ROOT, said, temporary, writeFiles } from "./run.ts";
import { aulaJson, CHAPTER, NO_THEME, ONE_CHAPTER, videoModule, writtenRepository } from "./written.ts";

const newCache = await cachesWith("en");

const FINDINGS = path.join(ROOT, "packages/aula-cli/test/fixtures/findings");

test(
  "a wrong repository or a wrong argument stops the command with its fix",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using wrong = await writtenRepository({
      "none/readme.txt": "",
      "no-entry/aula.json": aulaJson({}),
      "extra/aula.json": aulaJson({ extra: 1 }),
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
    const folders = ["none", "no-entry", "extra", "not-entry"];
    for (const folder of [...folders, "no-default-entry", "no-default-theme", "not-theme"])
      texts.push(await lines("check", "--repository", folder));
    for (const args of [
      ["check", "1"],
      ["check", "--video", "nobody"],
      ["export", "out/a.mov", "--video", "notes"],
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
  "the snapshot of a build for a server tells the parts that a change touches",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using temp = await temporary();
    const cwd = temp.at("repository");
    await copiedFixture("image-scene", cwd, path.join(cwd, "shared/example-kit"));
    const theme = 'export { theme as default } from "./shared/example-kit/index.ts";\n';
    await writeFiles(cwd, { "aula.json": aulaJson({}), "theme.ts": theme });
    /** The snapshot of the one video in the metadata file of a build now. */
    const snapshot = async (name: string): Promise<SnapshotVideo> => {
      const file = temp.at(`${name}.json`);
      const args = ["build", temp.at(name), "--for-server", file];
      const ran = await aula(args, { cwd, out: temp.at("out"), input: "", env: NO_PROGRAMS });
      expect(ran).toMatchObject({ code: 0, stderr: "" });
      const built: BuildBuilt = JSON.parse(await fs.readFile(file, "utf8"));
      const [video] = built.snapshot.videos;
      if (video == null) throw new Error("no video in the snapshot");
      return video;
    };
    const edit = async (file: string, from: string, to: string): Promise<void> => {
      const text = await fs.readFile(path.join(cwd, file), "utf8");
      expect(text).toContain(from);
      await fs.writeFile(path.join(cwd, file), text.replace(from, to));
    };
    const zooms = "a-picture-that-zooms.ts";

    const first = await snapshot("first");
    // A new line changes nothing in the snapshot.
    await edit(zooms, "", "\n");
    expect(await snapshot("line")).toEqual(first);

    /** What is not as in `first`: the head, and the fingerprint and the picture of each chapter. */
    const changes = async (name: string): Promise<unknown> => {
      const { head, chapters } = await snapshot(name);
      return {
        head: head !== first.head,
        chapters: chapters.map(({ fingerprint, picture }, at) => ({
          fingerprint: fingerprint !== first.chapters[at]?.fingerprint,
          picture: picture !== first.chapters[at]?.picture,
        })),
      };
    };
    await edit(zooms, "Two copies of one logo appear.", "Two copies of one logo fade in.");
    await fs.copyFile(path.join(ROOT, "fixtures/embed-clip/samples/tone.png"), path.join(cwd, "pictures/photo.png"));
    expect(await changes("say-and-picture")).toEqual({
      head: false,
      chapters: [
        { fingerprint: true, picture: true },
        { fingerprint: true, picture: false },
      ],
    });
    await edit("shared/example-kit/palette.ts", 'export const BG = "#11151B";', 'export const BG = "#20242A";');
    expect(await changes("colour")).toEqual({
      head: true,
      chapters: [
        { fingerprint: true, picture: true },
        { fingerprint: true, picture: true },
      ],
    });
  },
);

test("the times of the sentences stay in the asset cache", { tags: ["program"], timeout: 30_000 }, async () => {
  await using one = await writtenRepository({
    "aula.json": aulaJson({}),
    "theme.ts": NO_THEME,
    "index.ts": videoModule("one", ONE_CHAPTER),
    "chapter.ts": CHAPTER,
  });
  // The voice comes from the cache of this machine, and the times are new.
  const cache = await newCache(one.at("cache"));
  const timeline = (): Promise<Ran> =>
    aula(["timeline"], { cwd: one.cwd, out: one.out, input: "", env: { AULA_CACHE: cache, ...NO_PROGRAMS } });
  // Only this version of aula reads the folder.
  const { stdout: version } = await aula(["--version"], { cwd: one.cwd, out: one.out, input: "", env: {} });
  const times = path.join(cache, "aula-times", version.trim());
  const entries = async (): Promise<string[]> => (await fs.readdir(times)).toSorted();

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
  await fs.writeFile(path.join(times, changed), '{"_tag": "Ri');
  expect(await timeline()).toMatchObject({ code: 1, stderr: expect.stringContaining(changed) });
});
