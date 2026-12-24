// Every file of a repository is in the folder of its `aula.json`, or below it (ADR 58): `aula check` and
// `aula build` refuse an import with a path that leaves the folder. The rule does not touch a package.
import * as fs from "node:fs/promises";

import { expect, test } from "vitest";

import { aula, NO_PROGRAMS, type Ran } from "./run.ts";
import { aulaJson, NO_THEME, videoModule, writtenRepository } from "./written.ts";

/** The exit code of a command and all its text. */
const said = ({ code, stdout, stderr }: Ran): string => `${stdout}${stderr}exit ${String(code)}\n`;

const chapter = (head: string, object: string): string => `${head}
import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
export default AulaChapter({
  id: "one",
  heading: say\`One\`,
  metaphor: "a square",
  camera: "off",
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
  { tags: ["program"], timeout: 120_000 },
  async () => {
    await using written = await writtenRepository({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      "index.ts": `import { AulaSeries } from "@beff/aula";
import one from "./one/index.ts";
export { default as two } from "../two/index.ts";
export default AulaSeries({ id: "all", title: "All", videos: [one] });
`,
      "one/index.ts": VIDEO.replace("./chapter.ts", "../../../three/chapter.ts"),
      "one/thumbnail.ts": `import photo from "../../pictures/photo.svg";
import { AulaThumbnail, m } from "@beff/aula";
import { names } from "../names.ts";
export const used = names;
export default AulaThumbnail(() => m.Image(photo));
`,
      "names.ts": 'export { gone as names } from "../gone.ts";\n',
      // These files import more files out of the folder: only the import of the repository has an error.
      "../two/index.ts": 'export { default } from "../four/index.ts";\nexport const text: string = 1;\n',
      "../../three/chapter.ts": chapter('import { a } from "../five.ts";', "m.Square()"),
      "../pictures/photo.svg": SVG,
    });
    const checked = said(await written.run(["check"]));
    expect(checked).toMatchInlineSnapshot(`
      "index.ts
        3:32 error[import-outside]: "../two/index.ts" goes out of the folder of aula.json
             fix: move the file into the folder of aula.json
      names.ts
        1:31 error[import-outside]: "../gone.ts" goes out of the folder of aula.json
      one/index.ts
        9:27 error[import-outside]: "../../../three/chapter.ts" goes out of the folder of aula.json
      one/thumbnail.ts
        1:19 error[import-outside]: "../../pictures/photo.svg" goes out of the folder of aula.json
      exit 1
      "
    `);
    expect(said(await written.run(["build", written.out]))).toBe(checked);

    // From a folder above, the errors are the same, and `two/index.ts` is still out of the repository.
    const above = await aula(["check", "--repository", "repository"], {
      cwd: written.at(),
      out: written.out,
      input: "",
      env: NO_PROGRAMS,
    });
    expect(said(above)).toBe(checked.replaceAll(/^(?=\S+\.ts$)/gm, "repository/"));

    // An import for the types only: the bundler does not see it.
    await written.write({
      "index.ts": `import type { Size } from "../sizes.ts";
export const size: Size = 1;
export const other: import("../../gone.ts").Other = 1;
${VIDEO}`,
      "chapter.ts": chapter("", "m.Square()"),
      "../sizes.ts": "export type Size = number;\nexport const text: string = 1;\n",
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
    expect(said(await written.run(["build", written.out]))).toBe(types);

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
        2:19 error[import-outside]: "wrong-kit" goes out of the folder of aula.json
      exit 1
      "
    `);
    expect(said(await written.run(["build", written.out]))).toBe(packages);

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
  { tags: ["program"], timeout: 120_000 },
  async () => {
    await using written = await writtenRepository({
      "aula.json": aulaJson({}),
      "theme.ts": 'export { method as default } from "@beff/aula-method";\n',
      "index.ts": `import { AulaSeries } from "@beff/aula";
import one from "some-videos/one";
import two from "./two/index.ts";
export default AulaSeries({ id: "all", title: "All", videos: [one, two] });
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
    await fs.symlink("../../size.ts", written.at("repository/shared/size.ts"));
    // As a package manager links a package of a workspace: in a folder above the repository.
    await fs.mkdir(written.at("node_modules"));
    await fs.symlink("../videos", written.at("node_modules/some-videos"));

    const { code, stdout } = await written.run(["check"]);
    expect({ code, stdout }).toMatchObject({ code: 0, stdout: expect.not.stringContaining("repository-") });

    const built = await written.run(["build", written.out]);
    expect(built.code).toBe(0);
    const files = [...built.files].filter(([file]) => file.startsWith("one/"));
    // The site has the code of the chapter, and its picture.
    const modules = files.filter(([file]) => file.endsWith(".js")).map(([, bytes]) => bytes.toString());
    expect(modules.filter((text) => text.includes("A square fades in."))).toHaveLength(1);
    expect(files.filter(([file]) => /\/photo-[0-9a-f]+\.svg$/.test(file))).toHaveLength(1);
  },
);
