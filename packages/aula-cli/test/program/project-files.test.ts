// Every file of a project is in the folder of its `aula.json`, or below it (ADR 24): `aula check` and
// `aula build` refuse an import with a path that leaves the folder. The rule does not touch a package.
import * as fs from "node:fs/promises";

import { expect, test } from "vitest";

import { aula, NO_PROGRAMS, said } from "./run.ts";
import { aulaJson, CHAPTER, NO_THEME, videoModule, writtenProject } from "./written.ts";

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

const VIDEO = videoModule("one", { head: "", fields: "", chapters: '() => import("./chapter.ts")' });

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="8" height="8" fill="#fff"/></svg>';

test(
  "check and build refuse each import that leaves the folder of aula.json, one time",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using written = await writtenProject({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      "index.ts": `import { AulaPlaylist } from "@beff/aula";
import one from "./one/index.ts";
export { default as two } from "../two/index.ts";
export default AulaPlaylist({ id: "all", title: "All", videos: [one] });
`,
      "one/index.ts": VIDEO.replace("./chapter.ts", "../../../three/chapter.ts"),
      "one/thumbnail.ts": `import photo from "../../pictures/photo.svg";
import { AulaThumbnail, m } from "@beff/aula";
import { names } from "../names.ts";
export const used = names;
export default AulaThumbnail(() => m.Image(photo));
`,
      "names.ts": 'export { gone as names } from "../gone.ts";\n',
      // These files import more files out of the folder: only the import of the project has an error.
      "../two/index.ts": 'export { default } from "../four/index.ts";\nexport const text: string = 1;\n',
      "../../three/chapter.ts": chapter('import { a } from "../five.ts";', "m.Square()"),
      "../pictures/photo.svg": SVG,
    });
    const checked = said(await written.run(["check"]));
    expect(checked).toMatchInlineSnapshot(`
      "index.ts
        3:32 error[import-outside]: "../two/index.ts" goes out of the folder of aula.json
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
      "index.ts": `import type { Size } from "../sizes.ts";
export const size: Size = 1;
export const other: import("../../gone.ts").Other = 1;
${VIDEO}`,
      "chapter.ts": chapter("", "m.Square()"),
      "../sizes.ts": "export type Size = string;\nexport const text: string = 1;\n",
    });
    const types = said(await written.run(["check"]));
    expect(types).toMatchInlineSnapshot(`
      "index.ts
        1:27 error[import-outside]: "../sizes.ts" goes out of the folder of aula.json
             fix: move the file into the folder of aula.json
        3:28 error[import-outside]: "../../gone.ts" goes out of the folder of aula.json
      exit 1
      "
    `);

    // The name of a package with `../` after it, and a package whose module is out of it.
    await written.write({
      "index.ts": `export { default } from "a-kit/../../../two/index.ts";
import photo from "wrong-kit";
export const used = photo;
`,
      "node_modules/a-kit/package.json": '{ "name": "a-kit", "type": "module", "main": "./index.js" }',
      "node_modules/a-kit/index.js": "export const a = 1;\n",
      "node_modules/wrong-kit/package.json": '{ "name": "wrong-kit", "main": "../../../pictures/photo.svg" }',
    });
    const packages = said(await written.run(["check"]));
    expect(packages).toMatchInlineSnapshot(`
      "index.ts
        1:25 error[import-outside]: "a-kit/../../../two/index.ts" goes out of the folder of aula.json
             fix: move the file into the folder of aula.json
      exit 1
      "
    `);

    await written.write({ "index.ts": VIDEO, "aula.json": aulaJson({ entry: "../two/index.ts" }) });
    expect(said(await written.run(["check"]))).toMatchInlineSnapshot(`
      "aula.json
        1 error[bad-entry]: aula.json declares entry "../two/index.ts", which is not in the folder of aula.json
          fix: move the entry module into the folder of aula.json
      exit 1
      "
    `);
    await written.write({ "aula.json": aulaJson({ theme: "../theme.ts" }), "../theme.ts": NO_THEME });
    expect(said(await written.run(["build", written.out]))).toMatchInlineSnapshot(`
      "aula.json
        1 error[bad-entry]: aula.json declares theme "../theme.ts", which is not in the folder of aula.json
          fix: move the theme module into the folder of aula.json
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
      "aula.json": aulaJson({}),
      "theme.ts": 'export { method as default } from "@beff/aula-method";\n',
      "index.ts": `import { AulaPlaylist } from "@beff/aula";
import one from "some-videos/one";
import two from "./two/index.ts";
export default AulaPlaylist({ id: "all", title: "All", videos: [one, two] });
`,
      "two/index.ts": videoModule("two", { head: "", fields: "", chapters: '() => import("./chapter.ts")' }),
      "two/chapter.ts": chapter('import { size } from "../shared/size.ts";', "m.Square({ sideLength: size })"),
      "shared/names.ts": "",
      "../size.ts": "export const size = 2;\n",
      "../videos/package.json":
        '{ "name": "some-videos", "type": "module", "exports": { "./one": "./films/first/index.ts" } }',
      "../videos/films/first/index.ts": VIDEO,
      "../videos/films/first/chapter.ts": chapter(
        'import photo from "../../pictures/photo.svg";',
        "m.Image(photo, { height: 2 })",
      ),
      "../videos/pictures/photo.svg": SVG,
    });
    // A link in the folder is a file of the folder.
    await fs.symlink("../../size.ts", written.at("project/shared/size.ts"));
    // As a package manager links a package of a workspace: in a folder above the project.
    await fs.mkdir(written.at("node_modules"));
    await fs.symlink("../videos", written.at("node_modules/some-videos"));

    const { code, stdout } = await written.run(["check"]);
    expect({ code, stdout }).toMatchObject({ code: 0, stdout: expect.not.stringContaining("project-") });

    const built = await written.run(["build", written.out]);
    expect(built.code).toBe(0);
    // The site has the video of the package, and the picture of its chapter.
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
      "aula.json": aulaJson({}),
      "theme.ts": `import { fileNames, projectImport, projectLayout } from "@beff/aula-method";
export default {
  rules: { "file-names": fileNames, "project-import": projectImport, "project-layout": projectLayout },
};
`,
      "index.ts": `import { AulaPlaylist } from "@beff/aula";
import one from "./one/index.ts";
import two from "./second/index.ts";
export default AulaPlaylist({ id: "all", title: "All", videos: [one, two] });
`,
      "one/index.ts": VIDEO,
      "one/chapter.ts": CHAPTER.replace("m.Square()", "m.Square({ sideLength: size })").replace(
        /^/,
        'import { size } from "../shared/size.ts";\n',
      ),
      "second/index.ts": videoModule("two", {
        head: 'import { used } from "../one/sizeOfOne.ts";\nexport const kept = used;',
        fields: "",
        chapters: '() => import("./more/chapter.ts")',
      }),
      "second/more/chapter.ts": CHAPTER,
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
      second/more/chapter.ts
        11:9 warning[test-warning]: a warning of a move
      two: 0 errors, 1 warning, 0 open moves, 0 notes
      one/sizeOfOne.ts
        1:1 warning[file-names]: the file name sizeOfOne.ts is not kebab-case (the pattern **/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs})
            fix: rename it to size-of-one.ts
      second/index.ts
        1:22 warning[project-import]: video two: the module second/index.ts imports one/sizeOfOne.ts, outside second/ and shared/
             fix: import only files of second/, shared/ and packages
        4:16 warning[project-layout]: video two: the video module second/index.ts is not two/index.ts
             fix: move the video module to two/index.ts
      shared/size.ts
        1:22 warning[project-import]: the shared module shared/size.ts imports loose.ts, which is not in shared/ or a package
             fix: import only files of shared/ and packages from shared/
        1:22 warning[project-layout]: the module loose.ts is not in a video folder or shared/
             fix: move it into shared/ or the folder of a video, or make it the entry or the theme
      second/more/chapter.ts
        2:16 warning[project-layout]: video two: the chapter module second/more/chapter.ts is not directly in second/
             fix: move the chapter module into second/
      project: 2 videos, 0 errors, 8 warnings, 0 open moves, 0 notes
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
      "second/index.ts": videoModule("two", {
        head: 'import one from "../one/index.ts";\nexport const other = one.id;',
        fields: "",
        chapters: '() => import("./more/chapter.ts")',
      }),
    });
    expect(said(await written.run(["check", "--video", "two"]))).toMatchInlineSnapshot(`
      "second/more/chapter.ts
        11:9 warning[test-warning]: a warning of a move
      two: 0 errors, 1 warning, 0 open moves, 0 notes
      second/index.ts
        1:17 warning[project-import]: video two: the module second/index.ts imports one/index.ts, outside second/ and shared/
             fix: import only files of second/, shared/ and packages
        4:16 warning[project-layout]: video two: the video module second/index.ts is not two/index.ts
             fix: move the video module to two/index.ts
      second/more/chapter.ts
        2:16 warning[project-layout]: video two: the chapter module second/more/chapter.ts is not directly in second/
             fix: move the chapter module into second/
      project: 1 video, 0 errors, 4 warnings, 0 open moves, 0 notes
      next: aula timeline --video two
      exit 0
      "
    `);
  },
);
