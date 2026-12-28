// The rules of `@beff/aula-method` for the files of a project, in `aula check`: from the theme of the project and
// from the theme of a kit.
import { expect, test } from "vitest";

import { aulaJson, videoIn } from "../../aula-cli/test/aula-json.ts";
import { said } from "../../aula-cli/test/program/run.ts";
import { CHAPTER, thumbnailWith, writtenProject } from "../../aula-cli/test/program/written.ts";

/** The theme of the method with the settings `rules`. */
const methodTheme = (rules: string): string => `import { m } from "@beff/aula";
import { method } from "@beff/aula-method";
export default m.mergeTheme(method, { rules: ${rules} });
`;

test(
  "the rules of the theme read the files, the modules and the imports of the project",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using files = await writtenProject({
      "aula.json": aulaJson({ one: videoIn("one"), two: videoIn("second") }, {}),
      "theme.ts": methodTheme("{}"),
      "one/thumbnail.ts": thumbnailWith('import { a } from "../helpers.ts";\nexport const b = a;'),
      "second/thumbnail.ts": thumbnailWith('import { c } from "../shared/words.ts";\nexport const d = c;'),
      "shared/words.ts": 'import { b } from "../one/thumbnail.ts";\nexport const c = b;\n',
      "helpers.ts": 'export { a } from "a-kit";\n',
      // Not a module of the project: no finding.
      "node_modules/a-kit/package.json": '{ "name": "a-kit", "type": "module", "exports": "./index.ts" }',
      "node_modules/a-kit/index.ts": "export const a = 1;\n",
      // No module imports these. Only the names of the code files have a check.
      "README.md": "",
      Dockerfile: "",
      "Inter-OFL.txt": "",
      ".hidden/Not Read.ts": "",
      "one/Chart Final (2).svg": "",
      "one/OldDrafts/maçã-verde.test.ts": "",
      "one/OldDrafts/WhatInterestIs.ts": "",
      // Another project.
      "Other/aula.json": aulaJson({}, {}),
      "Other/Bad Name.ts": "",
    });
    expect(said(await files.run(["check"]))).toMatchInlineSnapshot(`
      "one/OldDrafts/WhatInterestIs.ts
        1:1 warning[file-names]: the file name WhatInterestIs.ts is not kebab-case (the pattern **/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs})
            fix: rename it to what-interest-is.ts
      second/thumbnail.ts
        1:1 warning[project-layout]: video two: the thumbnail second/thumbnail.ts is not in the folder two/
            fix: move the modules of the video into two/, and correct their paths in aula.json
      one/thumbnail.ts
        1:19 warning[project-layout]: the module helpers.ts is not in a video folder or shared/
             fix: move it into shared/ or the folder of a video, or make it a theme of aula.json
        1:19 warning[project-import]: video one: the module one/thumbnail.ts imports helpers.ts, outside one/ and shared/
             fix: import only files of one/, shared/ and packages
      shared/words.ts
        1:19 warning[project-import]: the shared module shared/words.ts imports one/thumbnail.ts, which is not in shared/ or a package
             fix: import only files of shared/ and packages from shared/
      project: 2 videos, 0 errors, 5 warnings, 0 open moves, 0 notes
      next: aula timeline --video one
      exit 0
      "
    `);
    // One video: its files, and no file of another video.
    expect(said(await files.run(["check", "--video", "one"]))).toMatchInlineSnapshot(`
      "one/thumbnail.ts
        1:19 warning[project-layout]: the module helpers.ts is not in a video folder or shared/
             fix: move it into shared/ or the folder of a video, or make it a theme of aula.json
        1:19 warning[project-import]: video one: the module one/thumbnail.ts imports helpers.ts, outside one/ and shared/
             fix: import only files of one/, shared/ and packages
      project: 1 video, 0 errors, 2 warnings, 0 open moves, 0 notes
      next: aula timeline --video one
      exit 0
      "
    `);
    // One chapter is not the project.
    expect((await files.run(["check", "--video", "one", "0"])).stdout).not.toContain("file-names");

    await files.write({
      "theme.ts": methodTheme(`{
        "file-names": ["error", { names: { "one/**": "snake_case", "one/**/*.ts": "any" } }],
        "project-layout": "off",
        "project-import": "off",
      }`),
    });
    expect(said(await files.run(["check"]))).toMatchInlineSnapshot(`
      "one/Chart Final (2).svg
        1:1 error[file-names]: the file name Chart Final (2).svg is not snake_case (the pattern one/**)
            fix: rename it to chart_final_2.svg
      project: 2 videos, 1 error, 0 warnings, 0 open moves, 0 notes
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);

    await files.write({
      "theme.ts": methodTheme(`{
        "file-names": ["warn", { names: { "**/*.ts": "kebab" as never } }],
        "project-layout": "off",
        "project-import": "off",
      }`),
    });
    expect(said(await files.run(["check"]))).toMatchInlineSnapshot(`
      "warning[file-names]: the pattern **/*.ts has the style "kebab", which is not a style
      fix: give the pattern one of these: kebab-case, camelCase, PascalCase, snake_case, any
      project: 2 videos, 0 errors, 1 warning, 0 open moves, 0 notes
      next: aula timeline --video one
      exit 0
      "
    `);
  },
);

test(
  "a thumbnail in shared/ is one warning, and the other modules of the video are at their places",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    const chapter = `export { size } from "./assets.ts";\n${CHAPTER}`;
    const thumbnail = "shared/thumbnail.ts";
    await using files = await writtenProject({
      // The folder of a video can be in that of its playlist.
      "aula.json": aulaJson(
        { one: { thumbnail, chapters: ["one/a.ts"] }, two: { thumbnail, chapters: ["films/two/a.ts"] } },
        {},
      ),
      "theme.ts": methodTheme("{}"),
      [thumbnail]: thumbnailWith(""),
      "one/a.ts": chapter,
      "one/assets.ts": "export const size = 1;\n",
      "films/two/a.ts": chapter,
      "films/two/assets.ts": "export const size = 2;\n",
    });
    const { stdout } = await files.run(["check"]);
    expect(stdout.split("\n").filter((line) => line.includes("[project-"))).toEqual([
      "  1:1 warning[project-layout]: video one: the module shared/thumbnail.ts is not directly in one/",
      "  1:1 warning[project-layout]: video two: the module shared/thumbnail.ts is not directly in films/two/",
    ]);
  },
);

test.each([
  { where: "another folder", folder: "wrong/" },
  { where: "the folder of aula.json", folder: "" },
])(
  "a video whose modules are all in $where is one warning",
  { tags: ["program"], timeout: 10_000 },
  async ({ folder }) => {
    await using files = await writtenProject({
      "aula.json": aulaJson({ one: videoIn(folder, "a.ts", "b.ts") }, {}),
      "theme.ts": methodTheme("{}"),
      [`${folder}thumbnail.ts`]: thumbnailWith(""),
      [`${folder}a.ts`]: `export { size } from "./assets.ts";\n${CHAPTER}`,
      [`${folder}b.ts`]: `export { size } from "./a.ts";\n${CHAPTER.replace('id: "one"', 'id: "two"')}`,
      [`${folder}assets.ts`]: 'export { size } from "./size.ts";\n',
      [`${folder}size.ts`]: "export const size = 1;\n",
    });
    const { stdout } = await files.run(["check"]);
    expect(stdout.split("\n").filter((line) => line.includes("[project-"))).toEqual([
      `  1:1 warning[project-layout]: video one: the thumbnail ${folder}thumbnail.ts is not in the folder one/`,
    ]);
  },
);

test(
  "a project with the theme of a kit gets the rules that the kit sets",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using files = await writtenProject({
      "aula.json": aulaJson({ one: videoIn(".") }, { theme: "shared/a-kit/theme.ts" }),
      "chartOne.svg": "",
      "old_chart.svg": "",
      "shared/a-kit/theme.ts": methodTheme('{ "file-names": ["error", { names: { "**/*.svg": "camelCase" } }] }'),
    });
    const { code, stdout } = await files.run(["check"]);
    expect(code).toBe(1);
    expect(stdout).toContain(
      "error[file-names]: the file name old_chart.svg is not camelCase (the pattern **/*.svg)\n",
    );
    expect(stdout).toContain("fix: rename it to oldChart.svg\n");
    expect(stdout).not.toContain("chartOne.svg");
  },
);
