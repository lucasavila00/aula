// The rules of `@beff/aula-method` for the files of a repository, in `aula check`: from the theme of the repository and
// from the theme of a kit.
import { expect, test } from "vitest";

import { said } from "../../aula-cli/test/program/run.ts";
import { aulaJson, videoModule, writtenRepository } from "../../aula-cli/test/program/written.ts";

/** The theme of the method with the settings `rules`. */
const methodTheme = (rules: string): string => `import { m } from "@beff/aula";
import { method } from "@beff/aula-method";
export default m.mergeTheme(method, { rules: ${rules} });
`;

/** The module of a video with no chapters. */
const noChapters = (id: string, head: string): string => videoModule(id, { head, fields: "", chapters: "" });

test(
  "the rules of the theme read the files, the modules and the imports of the repository",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using files = await writtenRepository({
      "aula.json": aulaJson({}),
      "theme.ts": methodTheme("{}"),
      "index.ts": `import { AulaPlaylist } from "@beff/aula";
import one from "./one/index.ts";
import two from "./second/index.ts";
export default AulaPlaylist({ id: "all", title: "All", videos: [one, two] });
`,
      "one/index.ts": noChapters("one", 'import { a } from "../helpers.ts";\nexport const b = a;'),
      "second/index.ts": noChapters("two", 'import { c } from "../shared/words.ts";\nexport const d = c;'),
      "shared/words.ts": 'import { b } from "../one/index.ts";\nexport const c = b;\n',
      "helpers.ts": 'export { a } from "a-kit";\n',
      // Not a module of the repository: no finding.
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
      // Another repository.
      "Other/aula.json": aulaJson({}),
      "Other/Bad Name.ts": "",
    });
    expect(said(await files.run(["check"]))).toMatchInlineSnapshot(`
      "one/OldDrafts/WhatInterestIs.ts
        1:1 warning[file-names]: the file name WhatInterestIs.ts is not kebab-case (the pattern **/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs})
            fix: rename it to what-interest-is.ts
      second/index.ts
        4:16 warning[repository-layout]: video two: the video module second/index.ts is not two/index.ts
             fix: move the video module to two/index.ts
      one/index.ts
        1:19 warning[repository-layout]: the module helpers.ts is not in a video folder or shared/
             fix: move it into shared/ or the folder of a video, or make it the entry or the theme
        1:19 warning[repository-import]: video one: the module one/index.ts imports helpers.ts, outside one/ and shared/
             fix: import only files of one/, shared/ and packages
      shared/words.ts
        1:19 warning[repository-import]: the shared module shared/words.ts imports one/index.ts, which is not in shared/ or a package
             fix: import only files of shared/ and packages from shared/
      repository: 2 videos, 0 errors, 5 warnings, 0 open moves, 0 notes
      next: aula timeline --video one
      exit 0
      "
    `);
    // One video: its files, and no file of another video.
    expect(said(await files.run(["check", "--video", "one"]))).toMatchInlineSnapshot(`
      "one: 0 errors, 0 warnings, 0 open moves, 0 notes
      one/index.ts
        1:19 warning[repository-layout]: the module helpers.ts is not in a video folder or shared/
             fix: move it into shared/ or the folder of a video, or make it the entry or the theme
        1:19 warning[repository-import]: video one: the module one/index.ts imports helpers.ts, outside one/ and shared/
             fix: import only files of one/, shared/ and packages
      next: aula timeline --video one
      exit 0
      "
    `);
    // One chapter is not the repository.
    expect((await files.run(["check", "--video", "one", "0"])).stdout).not.toContain("file-names");

    await files.write({
      "theme.ts": methodTheme(`{
        "file-names": ["error", { names: { "one/**": "snake_case", "one/**/*.ts": "any" } }],
        "repository-layout": "off",
        "repository-import": "off",
      }`),
    });
    expect(said(await files.run(["check"]))).toMatchInlineSnapshot(`
      "one/Chart Final (2).svg
        1:1 error[file-names]: the file name Chart Final (2).svg is not snake_case (the pattern one/**)
            fix: rename it to chart_final_2.svg
      repository: 2 videos, 1 error, 0 warnings, 0 open moves, 0 notes
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);

    await files.write({
      "theme.ts": methodTheme(`{
        "file-names": ["warn", { names: { "**/*.ts": "kebab" as never } }],
        "repository-layout": "off",
        "repository-import": "off",
      }`),
    });
    expect(said(await files.run(["check"]))).toMatchInlineSnapshot(`
      "warning[file-names]: the pattern **/*.ts has the style "kebab", which is not a style
      fix: give the pattern one of these: kebab-case, camelCase, PascalCase, snake_case, any
      repository: 2 videos, 0 errors, 1 warning, 0 open moves, 0 notes
      next: aula timeline --video one
      exit 0
      "
    `);
  },
);

test(
  "a repository with the theme of a kit gets the rules that the kit sets",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using files = await writtenRepository({
      "aula.json": aulaJson({ theme: "./shared/a-kit/theme.ts" }),
      "index.ts": noChapters("one", ""),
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
