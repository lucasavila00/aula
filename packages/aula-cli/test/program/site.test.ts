// The site of `aula build`: the pages of a project and its playlists, the imported files, and a second
// build in the same folder. commands.test.ts has the files of the site of one video, and the tests of
// packages/web-tests open the pages.
import * as fs from "node:fs/promises";
import path from "node:path";

import { expect, test } from "vitest";

import { wrongHashes } from "../support/hashed-names.ts";
import { buildCloud, startCloud } from "./cloud.ts";
import { aulaJson, inFolders, listed, ONE, videoIn } from "../support/aula-json.ts";
import { aula, NO_PROGRAMS, ownDaemon, type Ran } from "../support/run.ts";
import { CHAPTER, NO_THEME, writtenProject } from "../support/written.ts";

const LOGO =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1" fill="red"/></svg>';
/** The hash in the name of a file. */
const HASHED = /-[0-9a-f]{8}(?=\.)/;
/** The name of a saved file: the hash of its bytes. */
const SAVED = /[0-9a-f]{64}(?=$|\.)/;
/** A chapter that shows the logo of a kit. */
const logoChapter = (kit: string): string => `import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
import logo from "${kit}/index.ts";
export default AulaChapter({
  id: "logo",
  heading: say\`A logo\`,
  metaphor: "a logo",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say\`This is a logo.\`,
    show\`the logo fades in\`\`25%\`((s) => {
      s.play(m.FadeIn(m.Image(logo, { height: 1 })));
    }),
  ],
});
`;

test(
  "a site has the pages of its playlists and videos and the files that they import, and a second build takes the others away",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using written = await writtenProject({
      // The order of the file is the order of the site.
      "aula.json": aulaJson(
        {},
        {
          title: "My videos",
          description: "Two logos.",
          playlists: [
            { id: "last", title: "The last playlist", videos: listed(inFolders(["two"])) },
            { id: "first", title: "The first playlist", videos: listed(inFolders(["one"])) },
          ],
        },
      ),
      "theme.ts": NO_THEME,
      "one/chapter.ts": logoChapter("../kit"),
      "one/notes.md": "# Notes\n",
      "two/chapter.ts": logoChapter("../other-kit"),
      "unlisted/chapter.ts": logoChapter("../kit"),
      "kit/index.ts": 'export { default } from "./brand/logo.svg";\n',
      "kit/brand/logo.svg": LOGO,
      "kit/brand/unused.svg": LOGO,
      "other-kit/index.ts": 'export { default } from "./logo.svg";\n',
      "other-kit/logo.svg": LOGO,
    });
    const out = written.at("site");
    /** Builds the site: the exit code, the files that are not of the player, and all of them with their bytes. */
    const build = async (...args: string[]) => {
      const { code } = await written.run(["build", out, ...args]);
      const files = new Map<string, Buffer>();
      for await (const file of fs.glob("**/*", { cwd: out, withFileTypes: true }))
        if (file.isFile())
          files.set(
            path.relative(out, path.join(file.parentPath, file.name)),
            await fs.readFile(path.join(file.parentPath, file.name)),
          );
      const own = [...files.keys()].filter((name) => !name.startsWith("aula-npm/")).toSorted();
      return {
        code,
        files,
        own,
        names: own.map((name) => name.replace(HASHED, "").replace(SAVED, "<hash>")).toSorted(),
      };
    };

    const library = await build("--base", "/videos/");
    expect(library).toMatchObject({ code: 0 });
    expect(library.names).toMatchInlineSnapshot(`
      [
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>.png",
        "first/index.html",
        "index.html",
        "last/index.html",
        "llms.txt",
        "one/article/index.html",
        "one/index.html",
        "one/slides/index.html",
        "site.json",
        "two/article/index.html",
        "two/index.html",
        "two/slides/index.html",
      ]
    `);
    expect(String(library.files.get("llms.txt"))).toMatchInlineSnapshot(`
      "# My videos

      ## The last playlist

      - [The video two](two/article/)

      ## The first playlist

      - [The video one](one/article/)
      "
    `);
    const page = (name: string): string => String(library.files.get(name));
    expect(page("index.html")).toContain('<meta property="og:description" content="Two logos." />');
    expect(page("last/index.html")).toContain("<title>The last playlist</title>");
    expect(page("last/index.html")).toContain('<base href="/videos/" />');
    expect(page("one/index.html")).toContain('<meta property="og:title" content="The video one" />');
    const hashed = new Map([...library.files].filter(([file]) => library.own.includes(file) && HASHED.test(file)));
    expect(wrongHashes(hashed)).toEqual([]);

    // A second build gives the same files. A new picture changes the chapter that shows it.
    await written.write({ "kit/brand/logo.svg": LOGO.replace('width="1"', 'width="2"') });
    const picture = await build("--base", "/videos/");
    expect(
      picture.own
        .filter((name) => !library.own.includes(name))
        .map((name) => name.replace(HASHED, "").replace(SAVED, "<hash>")),
    ).toMatchInlineSnapshot(`
      [
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "site.json",
      ]
    `);

    // No file of the old playlists stays.
    const title = 'A & "B" <c>';
    await written.write({
      "aula.json": aulaJson({ ...inFolders(["one"]), three: videoIn("three") }, { title }),
    });
    const one = await build();
    expect(one.names).toMatchInlineSnapshot(`
      [
        "all/index.html",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>.png",
        "index.html",
        "llms.txt",
        "one/article/index.html",
        "one/index.html",
        "one/slides/index.html",
        "site.json",
        "three/article/index.html",
        "three/index.html",
        "three/slides/index.html",
      ]
    `);
    expect(String(one.files.get("index.html"))).toContain("<title>A &amp; &quot;B&quot; &lt;c&gt;</title>");
    expect(String(one.files.get("one/index.html"))).toContain('<base href="../" />');
    const folders = (await fs.readdir(out, { recursive: true, withFileTypes: true })).filter((f) => f.isDirectory());
    for (const folder of folders) expect(await fs.readdir(path.join(folder.parentPath, folder.name))).not.toEqual([]);
  },
);

/** A chapter that prints a line each time its text is read, and each time its move runs. */
const COUNTED = `import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
export default AulaChapter({
  id: "one",
  heading: say\`One\`,
  metaphor: "a square",
  ambientMotion: "off",
  timeline: () => (console.log("#timeline"), 0) || [
    paragraph({}, {}),
    say\`Vello draws a square.\`,
    show\`a square fades in\`\`25%\`((s) => {
      console.log("#move");
      s.play(m.FadeIn(m.Square()));
    }),
  ],
});
`;

/** How many times a build drew each part: the chapter prints a line each time. */
const drawn = ({ code, stdout, stderr }: Ran): { move: number; thumbnail: number; text: number } => {
  expect({ code, stderr }).toEqual({ code: 0, stderr: "" });
  const count = (line: string): number => stdout.split("\n").filter((one) => one === line).length;
  return { move: count("#move"), thumbnail: count("#thumbnail"), text: count("#timeline") };
};

// The output of a command is the same when it draws a chapter or reads its text two times, so this test counts
// (#2970). A command runs the moves one time in order with no clock, and one time for each clock that it needs.
test(
  "a command draws a chapter one time for each clock and its thumbnail one time",
  {
    tags: ["program"],
    timeout: 30_000,
  },
  async () => {
    await using written = await writtenProject({
      "aula.json": aulaJson(ONE, {}),
      "theme.ts": 'export default { narration: { narrator: "aula/george", prebuiltVoices: ["aula/george"] } };\n',
      "chapter.ts": COUNTED,
      "thumbnail.ts": `import { AulaDrawing, m } from "@beff/aula";
export default AulaDrawing(() => {
  console.log("#thumbnail");
  return m.Circle();
});
`,
    });
    const draws = async (...args: string[]) => drawn(await written.run(args));
    // The order, and the predicted clock.
    expect(await draws("check")).toMatchObject({ move: 2, thumbnail: 1 });
    // And the clock of the speech.
    const plain = await draws("build", written.at("site"));
    expect(plain).toMatchObject({ move: 3, thumbnail: 1 });
    expect(plain.text).toBeGreaterThan(0);
    expect(await draws("build", written.at("prebuilt"), "--prebuilt")).toEqual(plain);
    await using cloud = await startCloud();
    expect(drawn(await buildCloud(cloud, written))).toEqual(plain);
  },
);

test(
  "a site that aula cannot build is an error, and the old site stays",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using written = await writtenProject({
      "aula.json": aulaJson(
        {},
        {
          playlists: [
            {
              id: "one",
              title: "One",
              videos: [...listed({ one: videoIn("one") }), ...listed({ one: videoIn("one") })],
            },
          ],
        },
      ),
      "theme.ts": NO_THEME,
    });
    const out = written.at("site");
    await fs.mkdir(path.join(out, "old"), { recursive: true });
    await fs.writeFile(path.join(out, "old/index.html"), "an old page");
    const errors: string[] = [];
    const build = async (folder: string, ...args: string[]): Promise<void> => {
      const { code, stdout, stderr } = await written.run(["build", folder, ...args]);
      errors.push(
        `${stdout}${stderr}exit ${String(code)}`.replaceAll(written.cwd, "<project>").replaceAll(out, "<site>"),
      );
    };
    // Two videos with one localId.
    await build(out);
    await written.write({
      "aula.json": aulaJson({ one: videoIn("one"), two: { theme: "two/theme.ts", ...videoIn("two") } }, {}),
      "two/theme.ts": 'export default { narration: { narrator: "acme/hugh" } };\n',
    });
    // A folder in the project.
    await build(path.join(written.cwd, "site"));
    // A voice that this computer does not speak.
    await build(out, "--prebuilt");
    const exported = await written.run(["export", written.at("two.mp4"), "--video", "two"]);
    errors.push(`${exported.stderr}exit ${String(exported.code)}`);
    // A site list that names no files.
    await written.write({ "aula.json": aulaJson({ one: videoIn("one") }, {}) });
    await fs.writeFile(path.join(out, "site-deadbeef.json"), JSON.stringify({ _tag: "Right", right: { videos: [] } }));
    await build(out);
    // A thumbnail that throws.
    await written.write({
      "one/thumbnail.ts":
        'import { AulaDrawing, m } from "@beff/aula";\nexport default AulaDrawing(() => m.Circle({ radius: Number.NaN }));\n',
    });
    await build(out);
    expect(errors.join("\n\n")).toMatchInlineSnapshot(`
      "aula.json
        1:115 error[id-duplicate]: two parts of the site have the name "one"
              fix: give each playlist its own id and each video its own localId: the commands and the URLs of a site use it
        1:216 error[id-duplicate]: two parts of the site have the name "one"
      exit 1

      project: 2 videos, 0 errors, 0 warnings, 0 notes
      error[wrong-argument]: the output folder and the project folder hold each other
      fix: give an output folder that is outside the project folder
      exit 1

      aula.json
        1:230 error[voice-not-live]: theme.narration.narrator: "acme/hugh" is not a voice of aula, and the command has no --speech-server
              fix: add --speech-server <url>, the URL of the speech server that has acme/hugh, or give aula/george in theme.narration
                   For a voice of aula-cloud, its MCP tool make_narration_url gives this URL
      exit 1

      aula.json
        1:230 error[voice-not-live]: theme.narration.narrator: "acme/hugh" is not a voice of aula, and the command has no --speech-server
              fix: add --speech-server <url>, the URL of the speech server that has acme/hugh, or give --narrator aula/george
                   For a voice of aula-cloud, its MCP tool make_narration_url gives this URL
      exit 1

      project: 1 video, 0 errors, 0 warnings, 0 notes
      error[site-bundle]: the site list in the output folder does not list its files
      fix: remove the output folder, then run \`aula build\` again
      exit 1

      one/thumbnail.ts
        2:36 error[bad-argument]: Circle: radius must be a finite number; got the number NaN
      one: 1 error, 0 warnings, 0 notes
      project: 1 video, 1 error, 0 warnings, 0 notes
      exit 1"
    `);
    expect(await fs.readdir(out)).toEqual(["old", "site-deadbeef.json"]);
  },
);

test("a project with many videos builds with 1 GB of memory", { tags: ["program"], timeout: 30_000 }, async () => {
  const ids = Array.from({ length: 40 }, (_, at) => `video-${String(at)}`);
  await using written = await writtenProject({
    "aula.json": aulaJson(inFolders(ids), {}),
    "theme.ts": NO_THEME,
    ...Object.fromEntries(ids.map((id) => [`${id}/chapter.ts`, CHAPTER])),
  });
  const { cwd, out, at } = written;
  await fs.mkdir(at("config/aula"), { recursive: true });
  await fs.writeFile(at("config/aula/config.jsonc"), JSON.stringify({ limits: { maxMemoryGigabytes: 1 } }));
  // A command with another limit ends the daemon that the other tests share.
  await using daemon = await ownDaemon();
  const env = { ...NO_PROGRAMS, ...daemon.env, XDG_CONFIG_HOME: at("config") };
  const { code, stderr } = await aula(["build", path.join(out, "site")], { cwd, out, input: "", env });
  expect([code, stderr]).toEqual([0, ""]);
});
