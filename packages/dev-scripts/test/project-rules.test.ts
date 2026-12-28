// The rules of `@beff/aula-method` for the files of a project, in `aula check`: from the theme of the project and
// from the theme of a kit.
import { expect, test } from "vitest";

import { aulaJson, videoIn } from "../../aula-cli/test/aula-json.ts";
import { said } from "../../aula-cli/test/program/run.ts";
import { thumbnailWith, writtenProject } from "../../aula-cli/test/program/written.ts";

/** The theme of the method with the settings `rules`. */
const methodTheme = (rules: string): string => `import { m } from "@beff/aula";
import { method } from "@beff/aula-method";
export default m.mergeTheme(method, { rules: ${rules} });
`;

test(
  "the rule of the theme reads the names of the files of the project",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using files = await writtenProject({
      "aula.json": aulaJson({ one: videoIn("one"), two: videoIn("two") }, {}),
      "theme.ts": methodTheme("{}"),
      "one/thumbnail.ts": thumbnailWith(""),
      "two/thumbnail.ts": thumbnailWith(""),
      // Not a file of the project.
      "node_modules/a-kit/BadName.ts": "",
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
      project: 2 videos, 0 errors, 1 warning, 0 open moves, 0 notes
      next: aula timeline --video one
      exit 0
      "
    `);
    // One video: its files, and no file of another video.
    expect(said(await files.run(["check", "--video", "one"]))).toMatchInlineSnapshot(`
      "project: 1 video, 0 errors, 0 warnings, 0 open moves, 0 notes
      exit 0
      "
    `);
    // One chapter is not the project.
    expect((await files.run(["check", "--video", "one", "0"])).stdout).not.toContain("file-names");

    await files.write({
      "theme.ts": methodTheme(`{
        "file-names": ["error", { names: { "one/**": "snake_case", "one/**/*.ts": "any" } }],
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
