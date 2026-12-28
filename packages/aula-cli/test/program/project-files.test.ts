// Every file of a project is in the folder of its `aula.json`, or below it (ADR 24): `aula check` and
// `aula build` refuse an import with a path that leaves the folder. The rule does not touch a package.
import * as fs from "node:fs/promises";

import { expect, test } from "vitest";

import { aulaJson, inFolders, ONE, videoIn } from "../aula-json.ts";
import { aula, NO_PROGRAMS, said } from "./run.ts";
import { CHAPTER, NO_THEME, writtenProject } from "./written.ts";

const chapter = (head: string, object: string): string => `${head}
import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
export default AulaChapter({
  id: "one",
  heading: say\`One\`,
  metaphor: "a square",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say\`A square fades in.\`,
    show\`the square fades in\`\`25%\`((s) => {
      s.play(m.FadeIn(${object}));
    }),
  ],
});
`;

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="8" height="8" fill="#fff"/></svg>';

test(
  "check and build refuse each import that leaves the folder of aula.json, one time",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using written = await writtenProject({
      "aula.json": aulaJson(inFolders(["one"]), {}),
      "theme.ts": 'export { two } from "../two/index.ts";\nexport default {};\n',
      "one/thumbnail.ts": `import photo from "../../pictures/photo.svg";
import { AulaThumbnail, m } from "@beff/aula";
import { names } from "../names.ts";
export const used = names;
export default AulaThumbnail(() => m.Image(photo));
`,
      "names.ts": 'export { gone as names } from "../gone.ts";\n',
      // These files import more files out of the folder: only the import of the project has an error.
      "../two/index.ts": 'export { default } from "../four/index.ts";\nexport const text: string = 1;\n',
      "one/chapter.ts": chapter('import { a } from "../../../five.ts";', "m.Square()"),
      "../pictures/photo.svg": SVG,
    });
    const checked = said(await written.run(["check"]));
    expect(checked).toMatchInlineSnapshot(`
      "one/chapter.ts
        1:19 error[import-outside]: "../../../five.ts" goes out of the folder of aula.json
             fix: move the file into the folder of aula.json
      exit 1
      "
    `);
    expect(said(await written.run(["build", written.out]))).toBe(checked);

    // From a folder above, the errors are the same, and `two/index.ts` is still out of the project.
    const above = await aula(["check", "--project", "project"], {
      cwd: written.at(),
      out: written.out,
      input: "",
      env: NO_PROGRAMS,
    });
    expect(said(above)).toBe(checked.replaceAll(/^(?=\S+\.ts$)/gm, "project/"));

    // An import for the types only: the bundler does not see it. TypeScript does not get the file: with its type,
    // `size` has an error.
    await written.write({
      "aula.json": aulaJson(ONE, {}),
      "theme.ts": NO_THEME,
      "chapter.ts": chapter(
        `import type { Size } from "../sizes.ts";
export const size: Size = 1;
export const other: import("../../gone.ts").Other = 1;`,
        "m.Square()",
      ),
      "../sizes.ts": "export type Size = string;\nexport const text: string = 1;\n",
    });
    const types = said(await written.run(["check"]));
    expect(types).toMatchInlineSnapshot(`
      "chapter.ts
        1:27 error[import-outside]: "../sizes.ts" goes out of the folder of aula.json
             fix: move the file into the folder of aula.json
        3:28 error[import-outside]: "../../gone.ts" goes out of the folder of aula.json
      exit 1
      "
    `);

    // The name of a package with `../` after it, and a package whose module is out of it.
    await written.write({
      "chapter.ts": `export { default } from "a-kit/../../../two/index.ts";
import photo from "wrong-kit";
export const used = photo;
`,
      "node_modules/a-kit/package.json": '{ "name": "a-kit", "type": "module", "main": "./index.js" }',
      "node_modules/a-kit/index.js": "export const a = 1;\n",
      "node_modules/wrong-kit/package.json": '{ "name": "wrong-kit", "main": "../../../pictures/photo.svg" }',
    });
    const packages = said(await written.run(["check"]));
    expect(packages).toMatchInlineSnapshot(`
      "chapter.ts
        1:25 error[import-outside]: "a-kit/../../../two/index.ts" goes out of the folder of aula.json
             fix: move the file into the folder of aula.json
      one: 1 error, 0 warnings, 0 open moves, 0 notes
      project: 1 video, 1 error, 0 warnings, 0 open moves, 0 notes
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);

    await written.write({
      "chapter.ts": CHAPTER,
      "aula.json": aulaJson({ one: { ...videoIn("."), chapters: ["../two/chapter.ts"] } }, {}),
    });
    expect(said(await written.run(["check"]))).toMatchInlineSnapshot(`
      "aula.json
        1:193 error[bad-module]: playlists[0].videos[0].chapters[0]: "../two/chapter.ts" is not in the folder of aula.json
              fix: move the module into the folder of aula.json
      exit 1
      "
    `);
    await written.write({ "aula.json": aulaJson(ONE, { theme: "../theme.ts" }), "../theme.ts": NO_THEME });
    expect(said(await written.run(["build", written.out]))).toMatchInlineSnapshot(`
      "aula.json
        1:26 error[bad-module]: theme: "../theme.ts" is not in the folder of aula.json
             fix: move the module into the folder of aula.json
      exit 1
      "
    `);
  },
);

test(
  "the rule does not touch a package: a linked one keeps its chapters and its files",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using written = await writtenProject({
      "aula.json": aulaJson(inFolders(["one", "two"]), {}),
      "theme.ts": 'export { method as default } from "@beff/aula-method";\n',
      "one/chapter.ts": 'export { default } from "some-videos/one";\n',
      "two/chapter.ts": chapter('import { size } from "../shared/size.ts";', "m.Square({ sideLength: size })"),
      "shared/names.ts": "",
      "shared/sizes/two.ts": "export const size = 2;\n",
      "../videos/package.json":
        '{ "name": "some-videos", "type": "module", "exports": { "./one": "./films/first/chapter.ts" } }',
      "../videos/films/first/chapter.ts": chapter(
        'import photo from "../../pictures/photo.svg";',
        "m.Image(photo, { height: 2 })",
      ),
      "../videos/pictures/photo.svg": SVG,
    });
    // A link to a file of the folder is that file.
    await fs.symlink("sizes/two.ts", written.at("project/shared/size.ts"));
    // As a package manager links a package of a workspace: in a folder above the project.
    await fs.mkdir(written.at("node_modules"));
    await fs.symlink("../videos", written.at("node_modules/some-videos"));

    const { code, stdout } = await written.run(["check"]);
    expect({ code, stdout }).toMatchObject({ code: 0, stdout: expect.not.stringContaining("project-") });

    const built = await written.run(["build", written.out]);
    expect(built.code).toBe(0);
    // The site has the picture of the chapter of the package.
    const files = [...built.files];
    expect(files.filter(([file]) => file === "one/index.html")).toHaveLength(1);
    expect(files.filter(([file, bytes]) => file.startsWith("aula-mix/") && bytes.toString() === SVG)).toHaveLength(1);
  },
);

test(
  "check gives the same findings from the project, from the folder around it and from a folder next to it",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using written = await writtenProject({
      "aula.json": aulaJson(
        { one: videoIn("one", "chapter.ts"), two: videoIn("two", "more/chapter.ts"), three: videoIn("second") },
        {},
      ),
      "theme.ts": `import { fileNames, projectImport, projectLayout } from "@beff/aula-method";
export default {
  rules: { "file-names": fileNames, "project-import": projectImport, "project-layout": projectLayout },
};
`,
      "one/chapter.ts": CHAPTER.replace("m.Square()", "m.Square({ sideLength: size })").replace(
        /^/,
        'import { size } from "../shared/size.ts";\n',
      ),
      "two/more/chapter.ts": `import { used } from "../../one/sizeOfOne.ts";\nexport const kept = used;\n${CHAPTER}`,
      "one/sizeOfOne.ts": "export const used = 1;\n",
      "shared/size.ts": 'export { size } from "../loose.ts";\n',
      "loose.ts": "export const size = 2;\n",
      "../next/a.txt": "",
    });
    const inside = said(await written.run(["check"]));
    expect(inside).toMatchInlineSnapshot(`
      "one/chapter.ts
        12:9 warning[test-warning]: a warning of a move
      one: 0 errors, 1 warning, 0 open moves, 0 notes
      two/more/chapter.ts
        13:9 warning[test-warning]: a warning of a move
      two: 0 errors, 1 warning, 0 open moves, 0 notes
      one/sizeOfOne.ts
        1:1 warning[file-names]: the file name sizeOfOne.ts is not kebab-case (the pattern **/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs})
            fix: rename it to size-of-one.ts
      shared/size.ts
        1:22 warning[project-import]: the shared module shared/size.ts imports loose.ts, which is not in shared/ or a package
             fix: import only files of shared/ and packages from shared/
        1:22 warning[project-layout]: the module loose.ts is not in a video folder or shared/
             fix: move it into shared/ or the folder of a video, or make it a theme of aula.json
      two/more/chapter.ts
        1:22 warning[project-import]: video two: the module two/more/chapter.ts imports one/sizeOfOne.ts, outside two/ and shared/
             fix: import only files of two/, shared/ and packages
        1:1 warning[project-layout]: video two: the module two/more/chapter.ts is not directly in two/
            fix: move the module into two/, and correct its path in aula.json
      second/thumbnail.ts
        1:1 warning[project-layout]: video three: the thumbnail second/thumbnail.ts is not in the folder three/
            fix: move the modules of the video into three/, and correct their paths in aula.json
      project: 3 videos, 0 errors, 8 warnings, 0 open moves, 0 notes
      next: aula timeline --video one
      exit 0
      "
    `);
    const from = async (folder: string, project: string): Promise<string> =>
      said(
        await aula(["check", "--project", project], {
          cwd: written.at(folder),
          out: written.out,
          input: "",
          env: NO_PROGRAMS,
        }),
      );
    // Only the places change: they are paths from the current folder.
    const placed = (prefix: string): string => inside.replaceAll(/^(?=\S+\.ts$)/gm, prefix);
    expect(await from(".", "project")).toBe(placed("project/"));
    expect(await from("next", "../project")).toBe(placed("../project/"));

    // With `--video`, the rules read each module that the video loads, also that of another video.
    await written.write({
      "two/more/chapter.ts": `import one from "../../one/chapter.ts";\nexport const other = one.id;\n${CHAPTER}`,
    });
    expect(said(await written.run(["check", "--video", "two"]))).toMatchInlineSnapshot(`
      "two/more/chapter.ts
        13:9 warning[test-warning]: a warning of a move
      two: 0 errors, 1 warning, 0 open moves, 0 notes
      shared/size.ts
        1:22 warning[project-import]: the shared module shared/size.ts imports loose.ts, which is not in shared/ or a package
             fix: import only files of shared/ and packages from shared/
        1:22 warning[project-layout]: the module loose.ts is not in a video folder or shared/
             fix: move it into shared/ or the folder of a video, or make it a theme of aula.json
      two/more/chapter.ts
        1:17 warning[project-import]: video two: the module two/more/chapter.ts imports one/chapter.ts, outside two/ and shared/
             fix: import only files of two/, shared/ and packages
        1:1 warning[project-layout]: video two: the module two/more/chapter.ts is not directly in two/
            fix: move the module into two/, and correct its path in aula.json
      project: 1 video, 0 errors, 5 warnings, 0 open moves, 0 notes
      next: aula timeline --video two
      exit 0
      "
    `);
  },
);
