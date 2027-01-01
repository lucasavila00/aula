// The errors of a wrong command, the snapshot of `aula build-cloud`, and the times of the sentences. check.test.ts has
// the findings of a project. The two files run at the same time. The tests of crates/aula-site have the other errors
// of the fields of aula.json.
import * as fs from "node:fs/promises";
import path from "node:path";

import type { SnapshotVideo } from "aula-contract";
import { expect, test } from "vitest";

import { copiedFixture } from "../support/copied-fixture.ts";
import { buildCloud, onlyVideo, startCloud } from "./cloud.ts";
import { aulaJson, LINK_ID, listed, ONE, videoIn } from "../support/aula-json.ts";
import {
  fixtureJson,
  aula,
  cachesWith,
  NO_PROGRAMS,
  type Ran,
  ROOT,
  said,
  temporary,
  writeFiles,
} from "../support/run.ts";
import { CHAPTER, NO_THEME, writtenProject } from "../support/written.ts";

const newCache = await cachesWith("en");

const FINDINGS = path.join(ROOT, "packages/aula-cli/test/fixtures/findings");

test(
  "a wrong project or a wrong argument stops the command with its fix",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using wrong = await writtenProject({
      "none/readme.txt": "",
      "no-files/aula.json": aulaJson(ONE, {}),
      "extra/aula.json": aulaJson(ONE, { extra: 1 }),
      "not-chapter/aula.json": aulaJson(ONE, {}),
      "not-chapter/theme.ts": NO_THEME,
      "not-chapter/chapter.ts": 'export default { title: "Not a chapter" };\n',
      "no-default/aula.json": aulaJson(ONE, {}),
      "no-default/theme.ts": NO_THEME,
      "no-default/chapter.ts": "export const chapter = {};\n",
      "no-default-theme/aula.json": aulaJson(ONE, {}),
      "no-default-theme/theme.ts": "export const theme = {};\n",
      "no-default-theme/chapter.ts": CHAPTER,
      "not-theme/aula.json": aulaJson(ONE, {}),
      "not-theme/theme.ts": "export default 3;\n",
      "not-theme/chapter.ts": CHAPTER,
    });
    const lines = async (...args: string[]): Promise<string> =>
      `$ aula ${args.join(" ")}\n${said(await wrong.run(args))}`;
    const inFindings = ["--project", path.relative(wrong.cwd, FINDINGS)];
    const texts: string[] = [];
    const folders = ["none", "no-files", "extra", "not-chapter", "no-default", "no-default-theme", "not-theme"];
    for (const folder of folders) texts.push(await lines("check", "--project", folder));
    for (const args of [
      ["check", "1"],
      ["check", "--video", "nobody"],
      ["export", "out/a.mov", "--video", "notes"],
    ])
      texts.push((await lines(...args, ...inFindings)).replaceAll(path.relative(wrong.cwd, FINDINGS), "<findings>"));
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
    await writeFiles(cwd, { "aula.json": fixtureJson("image-scene", {}), "theme.ts": theme });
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

    // The files that the video reaches through its imports.
    const { files } = onlyVideo(await buildCloud(cloud, { cwd, out: temp.at("out") })).site;
    expect(files).toContain("shared/example-kit/palette.ts");
    expect(files?.filter((file) => !file.startsWith("shared/"))).toEqual([
      "a-picture-that-zooms.ts",
      "package-lock.json",
      "package.json",
      "pictures-in-a-scene.ts",
      "pictures/badge.gif",
      "pictures/diagram.svg",
      "pictures/logo.svg",
      "pictures/photo.jpg",
      "pictures/photo.png",
      "pictures/photo.webp",
      "theme.ts",
      "thumbnail.ts",
    ]);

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
    await fs.copyFile(
      new URL(import.meta.resolve("fixture-videos/embed-clip/samples/tone.png")),
      path.join(cwd, "pictures/photo.png"),
    );
    expect(await changes()).toEqual({
      head: false,
      chapters: [
        { fingerprint: false, picture: false },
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
        { fingerprint: true, picture: true },
      ],
    });
  },
);

/** A theme with more fields of `picture`, and more fields. */
const theme = (picture: string, more: string): string => `import { m } from "@beff/aula";
export default { picture: { notice: "For the team"${picture} }${more} };
`;
/** Two chapters: the heading and the picture of the second one. */
const chapters = (one: string, two: string): Record<string, string> => ({
  "a.ts": CHAPTER.replace('id: "one"', 'id: "a"'),
  "b.ts": CHAPTER.replace('id: "one"', 'id: "b"').replace("say`One`", `say\`${one}\``).replace("m.Square()", two),
});
const listOf = (...files: string[]): string => aulaJson({ one: { linkId: LINK_ID, ...videoIn(".", ...files) } }, {});

test(
  "the number and the heading of the default card are not in the picture of a chapter, and its look is",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using made = await writtenProject({
      "aula.json": listOf("a.ts", "b.ts"),
      "theme.ts": theme("", ""),
      ...chapters("The first heading", "m.Square()"),
    });
    await using cloud = await startCloud();
    const built = async (files: Record<string, string>) => {
      await made.write(files);
      const { text, site } = onlyVideo(await buildCloud(cloud, { cwd: made.cwd, out: made.out }));
      const last = text.chapters.at(-1);
      return { fingerprint: last?.fingerprint, picture: last?.picture, ...site.settings };
    };
    const first = await built({});
    /** What is not as in the first build: of the last chapter, and of the settings. */
    const changes = async (files: Record<string, string>): Promise<string[]> => {
      const now = await built(files);
      const keys = ["fingerprint", "picture", "music", "captions"] as const;
      return keys.filter((key) => now[key] !== first[key]);
    };
    // The chapter gets the number 1.
    expect(await changes({ "aula.json": listOf("b.ts") })).toEqual([]);
    expect(
      await changes({ "aula.json": listOf("a.ts", "b.ts"), ...chapters("Another longer one", "m.Square()") }),
    ).toEqual(["fingerprint"]);
    expect(await changes(chapters("The first heading", "m.Circle()"))).toEqual(["fingerprint", "picture"]);
    const same = chapters("The first heading", "m.Square()");
    const looks = ["fingerprint", "picture"];
    expect(await changes({ ...same, "theme.ts": theme(', heading: "#FF0000"', "") })).toEqual(looks);
    expect(await changes({ "theme.ts": theme(", kickerSize: 40", "") })).toEqual(["fingerprint", "picture"]);
    expect(await changes({ "theme.ts": theme("", "").replace("the team", "all") })).toEqual(looks);
    expect(await changes({ "theme.ts": theme("", ', captions: { size: "large" }') })).toEqual(["captions"]);
    // The card of a project can be anything: its number and its heading are in the picture.
    const own = { "theme.ts": theme(", card: (...all: Parameters<typeof m.card>) => m.card(...all)", "") };
    const { picture } = await built(own);
    const { picture: moved } = await built({ "aula.json": listOf("b.ts") });
    expect(moved).not.toBe(picture);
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
      "aula.json": aulaJson(
        {},
        {
          playlists: [
            {
              id: "all",
              title: "All",
              theme: "playlist-theme.ts",
              videos: listed({ one: { linkId: LINK_ID, ...videoIn(".", "a.ts", "b.ts") } }),
            },
          ],
        },
      ),
      "theme.ts": NO_THEME,
      "look.svg": svg(1),
      "playlist-theme.ts": `import { m } from "@beff/aula";
import look from "./look.svg";
const card: m.Card = (s, heading) => {
  s.addFixedInFrameMobjects(m.Image(look, { height: 0.3 }).toCorner(m.DR, { buff: 0.3 }));
  m.card(s, heading);
};
export default { picture: { card } };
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
    const [, a, b] = await pictures();
    await made.write({ "b.svg": svg(4) });
    const [, sameA, newB] = await pictures();
    expect([sameA === a, newB === b]).toEqual([true, false]);
    await made.write({ "look.svg": svg(5) });
    const [, newA, newestB] = await pictures();
    expect([newA === a, newestB === newB]).toEqual([false, false]);
  },
);

test(
  "a command keeps the scripts and the predicted times, and makes only the new ones",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using one = await writtenProject({
      "aula.json": aulaJson(ONE, {}),
      "theme.ts": NO_THEME,
      "chapter.ts": CHAPTER,
    });
    const cache = await newCache(one.at("cache"));
    const timeline = (...args: string[]): Promise<Ran> =>
      aula(["timeline", "--video", "one", ...args], {
        cwd: one.cwd,
        out: one.out,
        input: "",
        env: { AULA_CACHE: cache, ...NO_PROGRAMS },
      });
    const folders = (await fs.readdir(cache)).toSorted();
    const kept = async (): Promise<number> => (await fs.readdir(path.join(cache, "aula-check"))).length;
    const first = await timeline();
    expect(first.code).toBe(0);
    // The scripts of the title and of the chapter, and the times of their three sentences.
    expect(await kept()).toBe(5);
    expect(await timeline()).toEqual(first);
    expect(await timeline("--isolation", "process")).toEqual(first);
    expect(await kept()).toBe(5);
    await one.write({ "chapter.ts": CHAPTER.replace("draws a square", "draws a blue square") });
    const changed = await timeline();
    expect(changed.stdout).not.toBe(first.stdout);
    expect(await timeline("--isolation", "process")).toEqual(changed);
    // The script of the chapter and the time of the changed sentence are new. There is no speech and no drawing.
    expect(await kept()).toBe(7);
    expect((await fs.readdir(cache)).toSorted()).toEqual([...folders, "aula-check"].toSorted());
  },
);
