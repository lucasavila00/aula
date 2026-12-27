// The errors of a wrong command, the snapshot of `aula build-cloud`, and the cache of the times. check.test.ts has
// the findings of a project. The two files run at the same time. The tests of crates/aula-site have the other errors
// of the fields of aula.json.
import * as fs from "node:fs/promises";
import path from "node:path";

import type { SnapshotVideo } from "aula-engine/contract";
import { expect, test } from "vitest";

import { copiedFixture } from "../copied-fixture.ts";
import { buildCloud, onlyVideo, startCloud } from "./cloud.ts";
import { aula, cachesWith, NO_PROGRAMS, type Ran, ROOT, said, temporary, writeFiles } from "./run.ts";
import { aulaJson, CHAPTER, NO_THEME, ONE_CHAPTER, videoModule, writtenProject } from "./written.ts";

const newCache = await cachesWith("en");

const FINDINGS = path.join(ROOT, "packages/aula-cli/test/fixtures/findings");

test(
  "a wrong project or a wrong argument stops the command with its fix",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using wrong = await writtenProject({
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
    const inFindings = ["--project", path.relative(wrong.cwd, FINDINGS)];
    const texts: string[] = [];
    const folders = ["none", "no-entry", "extra", "not-entry"];
    for (const folder of [...folders, "no-default-entry", "no-default-theme", "not-theme"])
      texts.push(await lines("check", "--project", folder));
    for (const args of [
      ["check", "1"],
      ["check", "--video", "nobody"],
      ["export", "out/a.mov", "--video", "notes"],
    ])
      texts.push((await lines(...args, ...inFindings)).replaceAll(path.relative(wrong.cwd, FINDINGS), "<findings>"));
    // An open move stops an export before the narration.
    const fixtures = path.relative(wrong.cwd, path.join(ROOT, "fixtures"));
    texts.push(
      (await lines("export", "out/a.mp4", "--video", "first-video-draft", "--project", fixtures)).replaceAll(
        fixtures,
        "<fixtures>",
      ),
    );
    await expect(texts.join("\n").replaceAll(wrong.cwd, "<project>")).toMatchFileSnapshot(
      "__snapshots__/wrong-commands.txt",
    );
  },
);

test(
  "the snapshot of build-cloud tells the parts that a change touches",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using temp = await temporary();
    const cwd = temp.at("project");
    await copiedFixture("image-scene", cwd, path.join(cwd, "shared/example-kit"));
    const theme = 'export { theme as default } from "./shared/example-kit/index.ts";\n';
    await writeFiles(cwd, { "aula.json": aulaJson({}), "theme.ts": theme });
    await using cloud = await startCloud();
    /** The snapshot of the one video of a build now. */
    const snapshot = async (): Promise<SnapshotVideo> =>
      onlyVideo(await buildCloud(cloud, { cwd, out: temp.at("out") })).text;
    const edit = async (file: string, from: string, to: string): Promise<void> => {
      const text = await fs.readFile(path.join(cwd, file), "utf8");
      expect(text).toContain(from);
      await fs.writeFile(path.join(cwd, file), text.replace(from, to));
    };
    const zooms = "a-picture-that-zooms.ts";

    const first = await snapshot();
    // A new line changes nothing in the snapshot.
    await edit(zooms, "", "\n");
    expect(await snapshot()).toEqual(first);

    /** What is not as in `first`: the head, and the fingerprint and the picture of each chapter. */
    const changes = async (): Promise<unknown> => {
      const { head, chapters } = await snapshot();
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
    expect(await changes()).toEqual({
      head: false,
      chapters: [
        { fingerprint: true, picture: true },
        { fingerprint: true, picture: false },
      ],
    });
    await edit("shared/example-kit/palette.ts", 'export const BG = "#11151B";', 'export const BG = "#20242A";');
    expect(await changes()).toEqual({
      head: true,
      chapters: [
        { fingerprint: true, picture: true },
        { fingerprint: true, picture: true },
      ],
    });
  },
);

/** A picture with a part of the width `size`. */
const svg = (size: number): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><path d="M0 0h${size}v9H0z"/></svg>`;

/** A chapter that shows the picture `<id>.svg`. */
const pictureChapter = (id: string): string => `import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
import picture from "./${id}.svg";
export default AulaChapter({
  id: "${id}",
  heading: say\`One\`,
  metaphor: "a picture",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say\`Vello draws a picture.\`,
    show\`a picture fades in\`\`25%\`((s) => s.play(m.FadeIn(m.Image(picture)))),
  ],
});
`;

test(
  "a picture is in the fingerprint of each chapter that shows it, also with a kit and the theme of a playlist",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using made = await writtenProject({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      "look.svg": svg(1),
      "index.ts": `import { AulaPlaylist, m } from "@beff/aula";
import look from "./look.svg";
import video from "./video.ts";
const card: m.Card = (s, heading) => {
  s.addFixedInFrameMobjects(m.Image(look, { height: 0.3 }).toCorner(m.DR, { buff: 0.3 }));
  m.card(s, heading);
};
export default AulaPlaylist({ id: "all", title: "All", theme: { picture: { card } }, videos: [video] });
`,
      "kit.ts": `import { AulaVideo, say } from "@beff/aula";
export const videoOf = (parts: Pick<Parameters<typeof AulaVideo>[0], "chapters" | "thumbnail">) =>
  AulaVideo({ ...parts, id: "one", linkId: "A".repeat(22), music: false, title: say\`One\` });
`,
      "video.ts": `import { videoOf } from "./kit.ts";
export default videoOf({
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a.ts"), () => import("./b.ts")],
});
`,
      "a.ts": pictureChapter("a"),
      "a.svg": svg(2),
      "b.ts": pictureChapter("b"),
      "b.svg": svg(3),
    });
    await using cloud = await startCloud();
    const pictures = async (): Promise<string[]> => {
      const { text } = onlyVideo(await buildCloud(cloud, { cwd: made.cwd, out: made.out }));
      return text.chapters.map((one) => one.picture);
    };
    const [a, b] = await pictures();
    await made.write({ "b.svg": svg(4) });
    const [sameA, newB] = await pictures();
    expect([sameA === a, newB === b]).toEqual([true, false]);
    await made.write({ "look.svg": svg(5) });
    const [newA, newestB] = await pictures();
    expect([newA === a, newestB === newB]).toEqual([false, false]);
  },
);

test("the times of the sentences stay in the asset cache", { tags: ["program"], timeout: 30_000 }, async () => {
  await using one = await writtenProject({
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
