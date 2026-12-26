// The site of `aula build`: the pages of a library and a playlist, the imported files, and a second
// build in the same folder. commands.test.ts has the files of the site of one video, and the tests of
// packages/web-tests open the pages.
import * as fs from "node:fs/promises";
import path from "node:path";

import type { BuildBuilt } from "aula-engine/contract";
import { siteSpeech } from "aula-engine/test";
import { expect, test } from "vitest";

import { wrongHashes } from "../fixtures/hashed-names.ts";
import { aulaJson, NO_THEME, ONE_CHAPTER, videoModule, writtenRepository } from "./written.ts";

const LOGO =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1" fill="red"/></svg>';
/** The hash in the name of a file. */
const HASHED = /-[0-9a-f]{8}(?=\.)/;
/** The name of a saved file: the hash of its bytes. */
const SAVED = /[0-9a-f]{64}$/;
const NONE = { head: "", fields: "", chapters: "" };
/** A chapter that shows the logo of a kit. */
const logoChapter = (kit: string): string => `import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
import logo from "${kit}/index.ts";
export default AulaChapter({
  id: "logo",
  heading: say\`A logo\`,
  metaphor: "a logo",
  camera: "off",
  timeline: () => [
    paragraph({}, {}),
    say\`This is a logo.\`,
    show\`the logo fades in\`\`25%\`((s) => {
      s.play(m.FadeIn(m.Image(logo, { height: 1 })));
    }),
  ],
});
`;

const playlist = (ids: readonly string[]): string => `import { AulaPlaylist } from "@beff/aula";
${ids.map((id) => `import ${id} from "./${id}/index.ts";`).join("\n")}
export default AulaPlaylist({ id: "all", title: 'A & "B" <c>', videos: [${ids.join(", ")}] });
`;

test(
  "a site has the pages of its playlists and videos and the files that they import, and a second build takes the others away",
  { tags: ["program"], timeout: 120_000 },
  async () => {
    await using written = await writtenRepository({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      // The order of the code is the order of the site.
      "index.ts": `import { AulaLibrary, AulaPlaylist } from "@beff/aula";
import one from "./one/index.ts";
import two from "./two/index.ts";
export default AulaLibrary({
  id: "library",
  title: "My videos",
  playlists: [
    AulaPlaylist({ id: "last", title: "The last playlist", videos: [two] }),
    AulaPlaylist({ id: "first", title: "The first playlist", videos: [one] }),
  ],
});
`,
      "one/index.ts": videoModule("one", ONE_CHAPTER),
      "one/chapter.ts": logoChapter("../kit"),
      "one/notes.md": "# Notes\n",
      "two/index.ts": videoModule("two", ONE_CHAPTER),
      "two/chapter.ts": logoChapter("../other-kit"),
      "unlisted/index.ts": videoModule("unlisted", NONE),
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
      return { code, files, own, names: own.map((name) => name.replace(HASHED, "").replace(SAVED, "<hash>")) };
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
        "first/index.html",
        "index.html",
        "last/index.html",
        "llms.txt",
        "one/article/index.html",
        "one/aula-bundle.json",
        "one/index.html",
        "one/slides/index.html",
        "site.json",
        "two/article/index.html",
        "two/aula-bundle.json",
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
    expect(page("last/index.html")).toContain("<title>The last playlist</title>");
    expect(page("last/index.html")).toContain('<base href="/videos/" />');
    expect(page("one/index.html")).toContain('<meta property="og:title" content="The video one" />');
    const hashed = new Map([...library.files].filter(([file]) => library.own.includes(file) && HASHED.test(file)));
    expect(await wrongHashes(hashed)).toEqual([]);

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

    // A playlist has no page of its own: it is the root page. No file of the library stays.
    await written.write({ "index.ts": playlist(["one", "three"]), "three/index.ts": videoModule("three", NONE) });
    const one = await build();
    expect(one.names).toMatchInlineSnapshot(`
      [
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "aula-mix/<hash>",
        "index.html",
        "llms.txt",
        "one/article/index.html",
        "one/aula-bundle.json",
        "one/index.html",
        "one/slides/index.html",
        "site.json",
        "three/article/index.html",
        "three/aula-bundle.json",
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
  camera: "off",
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

// The output of a command is the same when it draws a chapter or reads its text two times, so this test counts
// (#2970). A command runs the moves one time in order with no clock, and one time for each clock that it needs.
test(
  "a command draws a chapter one time for each clock and its thumbnail one time, and the steps after the check read its text one time",
  {
    tags: ["program"],
    timeout: 180_000,
  },
  async () => {
    await using written = await writtenRepository({
      "aula.json": aulaJson({}),
      "theme.ts": 'export default { narration: { narrator: "aula/george", prebuiltVoices: ["aula/george"] } };\n',
      "index.ts": videoModule("one", ONE_CHAPTER),
      "chapter.ts": COUNTED,
      "thumbnail.ts": `import { AulaThumbnail, m } from "@beff/aula";
export default AulaThumbnail(() => {
  console.log("#thumbnail");
  return m.Circle();
});
`,
    });
    const draws = async (...args: string[]): Promise<{ move: number; thumbnail: number; text: number }> => {
      const { code, stdout, stderr } = await written.run(args);
      expect({ code, stderr }).toEqual({ code: 0, stderr: "" });
      const count = (line: string): number => stdout.split("\n").filter((one) => one === line).length;
      return { move: count("#move"), thumbnail: count("#thumbnail"), text: count("#timeline") };
    };
    // The order, and the predicted clock.
    expect(await draws("check")).toMatchObject({ move: 2, thumbnail: 1 });
    // And the clock of the speech.
    const plain = await draws("build", written.at("site"));
    expect(plain).toMatchObject({ move: 3, thumbnail: 1 });
    expect(plain.text).toBeGreaterThan(0);
    const metadata = written.at("aula-build.json");
    // The server makes the speech, so its build draws only on the predicted clock.
    expect(await draws("build", written.at("host"), "--for-server", metadata)).toEqual({
      move: 2,
      thumbnail: 1,
      text: plain.text - 1,
    });
    expect(await draws("build", written.at("prebuilt"), "--prebuilt")).toEqual(plain);
    // A process of its own, on checked code: only the clock of the voice.
    const built: BuildBuilt = JSON.parse(await fs.readFile(metadata, "utf8"));
    await fs.writeFile(written.at("missing.json"), JSON.stringify(await siteSpeech(built)));
    const narrate = ["narrate", written.at("missing.json"), written.at("speech"), "--narrator-url", "http://127.0.0.1"];
    expect((await written.run(narrate)).code).toBe(0);
    expect(await draws("mix", written.at("speech"), written.at("mix"))).toMatchObject({ move: 1, thumbnail: 1 });
  },
);

test(
  "a site that aula cannot build is an error, and the old site stays",
  { tags: ["program"], timeout: 120_000 },
  async () => {
    await using written = await writtenRepository({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      "index.ts": playlist(["one", "two"]),
      "one/index.ts": videoModule("one", NONE),
      "two/index.ts": videoModule("one", NONE),
    });
    const out = written.at("site");
    await fs.mkdir(path.join(out, "old"), { recursive: true });
    await fs.writeFile(path.join(out, "old/index.html"), "an old page");
    const errors: string[] = [];
    const build = async (folder: string, ...args: string[]): Promise<void> => {
      const { code, stdout, stderr } = await written.run(["build", folder, ...args]);
      errors.push(
        `${stdout}${stderr}exit ${String(code)}`.replaceAll(written.cwd, "<repository>").replaceAll(out, "<site>"),
      );
    };
    // Two videos with one id.
    await build(out);
    await written.write({
      "two/index.ts": videoModule("two", { ...NONE, fields: 'theme: { narration: { narrator: "phonon/hugh" } },' }),
    });
    // A folder in the repository.
    await build(path.join(written.cwd, "site"));
    // A voice that this computer does not speak.
    await build(out, "--prebuilt");
    const exported = await written.run(["export", written.at("two.mp4"), "--video", "two"]);
    errors.push(`${exported.stderr}exit ${String(exported.code)}`);
    // A site list that names no files.
    await written.write({ "index.ts": playlist(["one"]) });
    await fs.writeFile(path.join(out, "site-deadbeef.json"), JSON.stringify({ _tag: "Right", right: { videos: [] } }));
    await build(out);
    // A thumbnail that throws.
    await written.write({
      "one/thumbnail.ts":
        'import { AulaThumbnail, m } from "@beff/aula";\nexport default AulaThumbnail(() => m.Circle({ radius: Number.NaN }));\n',
    });
    await build(out);
    expect(errors.join("\n\n")).toMatchInlineSnapshot(`
      "two/index.ts
        3:16 error[id-duplicate]: two parts of the site have the id "one": the video "The video one" and the video "The video one"
             fix: list each video and each playlist one time, and give each one its own id: the id is its URL
      exit 1

      repository: 2 videos, 0 errors, 0 warnings, 0 open moves, 0 notes
      error[wrong-argument]: the output folder and the repository folder hold each other
      fix: give an output folder that is outside the repository folder
      exit 1

      error[voice-not-live]: this computer cannot speak phonon/hugh: only an aula-cloud install makes its speech
      fix: push the video to aula-cloud, or name only aula/george in theme.narration.narrator and prebuiltVoices
      exit 1

      error[voice-not-live]: this computer cannot speak phonon/hugh: only an aula-cloud install makes its speech
      fix: push the video to aula-cloud, or name only aula/george in theme.narration.narrator and prebuiltVoices
      exit 1

      one: 0 errors, 0 warnings, 0 open moves, 0 notes
      error[site-bundle]: the site list in the output folder does not list its files
      fix: remove the output folder, then run \`aula build\` again
      exit 1

      one/thumbnail.ts
        2:38 error[bad-argument]: Circle: radius must be a finite number; got the number NaN
      one: 1 error, 0 warnings, 0 open moves, 0 notes
      exit 1"
    `);
    expect(await fs.readdir(out)).toEqual(["old", "site-deadbeef.json"]);
  },
);
