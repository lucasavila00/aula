// A project in the middle of an edit: a part of it is not there or is broken. A command that does not use the part gives the
// same text and the same files as in the whole project. A command that uses it gives each error of it.
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";

import { afterAll, beforeAll, expect, test } from "vitest";

import { aulaJson, LINK_ID, videoIn } from "../support/aula-json.ts";
import { buildCloud, startCloud } from "./cloud.ts";
import { aula, cachesWith, NO_PROGRAMS, type Ran, said, temporary, writeFiles } from "../support/run.ts";
import { CHAPTER, NO_THEME, thumbnailWith } from "../support/written.ts";

const newCache = await cachesWith("en");

const PNG = "one.png";
const MP4 = "one.mp4";

/** The commands that run the code of a project, with `<out>` for the folder of their files. `ready` is a video that no case
 * breaks, `draft` is the one in work, and `later` comes after it in its playlist. `export` ends at ffmpeg, which is not there. */
const COMMANDS = {
  draw: ["draw", `<out>/${PNG}`],
  "ready: check": ["check", "--video", "ready"],
  "ready: check 1": ["check", "--video", "ready", "1"],
  "ready: export": ["export", `<out>/${MP4}`, "--video", "ready"],
  "draft: check 0": ["check", "--video", "draft", "0"],
  "draft: check 1": ["check", "--video", "draft", "1"],
  "draft: timeline 1": ["timeline", "--video", "draft", "1"],
  "draft: preview 1": ["preview", "<out>", "--video", "draft", "1"],
  "draft: check 2": ["check", "--video", "draft", "2"],
  "draft: timeline": ["timeline", "--video", "draft"],
  "draft: preview thumbnail": ["preview", "<out>", "--video", "draft", "thumbnail"],
  "draft: preview": ["preview", "<out>", "--video", "draft"],
  "draft: check": ["check", "--video", "draft"],
  "draft: export": ["export", `<out>/${MP4}`, "--video", "draft"],
  check: ["check"],
  build: ["build", "<out>"],
} as const;
type Name = keyof typeof COMMANDS;
const NAMES = Object.keys(COMMANDS).filter((name): name is Name => name in COMMANDS);

/** The commands that use a part of `draft`. */
const ALL: readonly Name[] = NAMES;
const DRAFT = NAMES.filter((name) => name !== "draw" && !name.startsWith("ready"));
const SECOND = DRAFT.filter((name) => !/ [01]$|thumbnail$/.test(name));
const THUMBNAIL = DRAFT.filter((name) => !/ \d$|timeline$/.test(name));
const EITHER = DRAFT.filter((name) => SECOND.includes(name) || THUMBNAIL.includes(name));
/** One command of each kind: enough for a part that stops all the commands on `draft` with one error, and for the kit, which
 * stops the same commands as its chapter. */
const KINDS: readonly Name[] = [
  "draw",
  "ready: check",
  "draft: check 1",
  "draft: timeline",
  "draft: preview thumbnail",
  "draft: export",
  "check",
  "build",
];
const LINK = DRAFT.filter((name) => !/ \d$|timeline|preview/.test(name));

/** Each case has the places of its errors in this text. */
const AULA_JSON = `{
  "language": "en",
  "theme": "theme.ts",
  "title": "Edits",
  "playlists": [
    {
      "id": "done",
      "title": "Done",
      "videos": [
        {
          "localId": "ready",
          "title": "Ready",
          "music": false,
          "thumbnail": "ready/thumbnail.ts",
          "chapters": ["ready/one.ts", "ready/two.ts"]
        }
      ]
    },
    {
      "id": "new",
      "title": "New",
      "theme": "new/theme.ts",
      "videos": [
        {
          "localId": "draft",
          "title": "Draft",
          "music": false,
          "theme": "draft/theme.ts",
          "thumbnail": "draft/thumbnail.ts",
          "chapters": ["draft/one.ts", "draft/two.ts"]
        },
        {
          "localId": "later",
          "title": "Later",
          "music": false,
          "thumbnail": "later/thumbnail.ts",
          "chapters": ["later/one.ts"]
        }
      ]
    }
  ]
}
`;

/** The text of `aula.json` with `now` in place of `before`. */
function json(before: string, now: string): string {
  expect(AULA_JSON.split(before)).toHaveLength(2);
  return AULA_JSON.replace(before, now);
}

const SECOND_CHAPTER = CHAPTER.replace('id: "one"', 'id: "two"');
/** Its kit is of `draft` only. */
const KIT_CHAPTER = `import { side } from "../kit/side.ts";\nexport const used = side;\n${SECOND_CHAPTER}`;
const TYPE_ERROR = "export const text: string = 1;\n";
const THROW = 'throw new Error("not ready");\n';

const FILES: Readonly<Record<string, string>> = {
  "aula.json": AULA_JSON,
  "theme.ts": NO_THEME,
  "new/theme.ts": NO_THEME,
  "draft/theme.ts": NO_THEME,
  "kit/side.ts": "export const side: number = 1;\n",
  "ready/thumbnail.ts": thumbnailWith(""),
  "ready/one.ts": CHAPTER,
  "ready/two.ts": SECOND_CHAPTER,
  "draft/thumbnail.ts": thumbnailWith(""),
  "draft/one.ts": CHAPTER,
  "draft/two.ts": KIT_CHAPTER,
  "later/thumbnail.ts": thumbnailWith(""),
  "later/one.ts": CHAPTER,
  // Nothing uses these, and they are always broken.
  "sketch.ts": "export default AulaDrawing(() => m.Square(",
  "draft/one.test.ts": 'const a: string = 1;\nimport "./gone.ts";\n',
  "tsconfig.json": '{ "compilerOptions": ',
};

const SKETCH = 'import { AulaDrawing, m } from "@beff/aula";\nexport default AulaDrawing(() => m.Square());\n';

/** What changes in a project: the new text of each file, or null for a file that is not there. */
type Edit = Readonly<Record<string, string | null | undefined>>;

/** `ran` with the SHA-256 of each file in place of its bytes: `toEqual` compares the bytes of a site slowly. */
const hashed = (ran: Ran): Ran => ({
  ...ran,
  files: new Map([...ran.files].map(([file, bytes]) => [file, createHash("sha256").update(bytes).digest()])),
});

/** A project of `FILES` in a temporary folder. `signal` ends its commands when no test runs. */
async function project(signal?: AbortSignal | null | undefined) {
  const temp = await temporary();
  const cwd = temp.at("project");
  await fs.mkdir(cwd);
  const edit = async (changed: Edit): Promise<void> => {
    for (const [file, text] of Object.entries(changed))
      await (text == null ? fs.rm(path.join(cwd, file)) : writeFiles(cwd, { [file]: text }));
  };
  await edit(FILES);
  const run = async (name: Name, input: string): Promise<Ran> => {
    const out = temp.at(name);
    const args = COMMANDS[name].map((arg) => arg.replace("<out>", out));
    return hashed(await aula(args, { cwd, out, input, env: NO_PROGRAMS, signal }));
  };
  return {
    cwd,
    at: temp.at,
    edit,
    run,
    /** What each of `names` does. */
    runAll: async (names: readonly Name[]) =>
      new Map(await Promise.all(names.map(async (name) => [name, await run(name, SKETCH)] as const))),
    [Symbol.asyncDispose]: temp[Symbol.asyncDispose],
  };
}

/** What each command does in the whole project. */
const whole = new Map<Name, Ran>();
const hook = new AbortController();
// Some commands in each hook: a hook has the time limit of a test.
for (let start = 0; start < NAMES.length; start += 4)
  beforeAll(async () => {
    await using good = await project(hook.signal);
    for (const [name, ran] of await good.runAll(NAMES.slice(start, start + 4))) whole.set(name, ran);
  }, 10_000);
afterAll(() => {
  hook.abort();
});

/** Its text, with no random link id. */
const text = (ran: Ran): string => said(ran).replaceAll(/(?<=\\?"linkId\\?": \\?")[\w-]{22}(?=\\?")/g, "<new>");

/** The text of each command, with the commands that have the same one together. */
function grouped(all: Iterable<readonly [Name, Ran]>): string {
  const texts = new Map<string, Name[]>();
  for (const [name, ran] of all) texts.set(text(ran), [...(texts.get(text(ran)) ?? []), name]);
  return [...texts].map(([one, names]) => `[${names.join(", ")}]\n${one}`).join("\n");
}

/** The ways to break a module: its text after the edit. */
const WAYS = {
  "is not there": () => null,
  "is empty": () => "",
  "has a syntax error": (before: string) => `${before}export const = 1;\n`,
  throws: (before: string) => `${THROW}${before}`,
} as const;
type Way = keyof typeof WAYS;

/** The modules, with the commands that use each one, and the ways of its cases: each way is in a chapter and in a theme. */
const MODULES: readonly (readonly [string, readonly Name[], readonly Way[]])[] = [
  ["draft/two.ts", SECOND, ["is not there", "is empty", "has a syntax error", "throws"]],
  ["kit/side.ts", SECOND, ["is not there"]],
  ["draft/thumbnail.ts", THUMBNAIL, ["is not there", "throws"]],
  ["draft/theme.ts", DRAFT, ["is empty", "throws"]],
  ["new/theme.ts", DRAFT, ["is not there"]],
  ["theme.ts", ALL, ["has a syntax error"]],
];

/** A case: its name, the edit, and the commands that it stops. */
type Case = readonly [string, Edit, readonly Name[]];

const LATER_LINK = "EBESExQVFhcYGRobHB0eHw";
const DRAFT_TITLE = '"title": "Draft",';
const CASES: readonly Case[] = [
  ...MODULES.flatMap(([file, stops, ways]) =>
    ways.map((way): Case => [`${file} ${way}`, { [file]: WAYS[way](FILES[file] ?? "") }, stops]),
  ),
  ["the thumbnail and a chapter are not there", { "draft/thumbnail.ts": null, "draft/two.ts": null }, EITHER],
  [
    "a chapter imports a picture that is not there",
    { "draft/two.ts": `import "./gone.png";\n${SECOND_CHAPTER}` },
    SECOND,
  ],
  ["a chapter imports a package that is not there", { "draft/two.ts": `import "a-kit";\n${SECOND_CHAPTER}` }, SECOND],
  [
    "the picture of a thumbnail is cut short",
    {
      "draft/photo.svg": "<svg",
      "draft/thumbnail.ts": `import photo from "./photo.svg";\nimport { AulaDrawing, m } from "@beff/aula";\nexport default AulaDrawing(() => m.Image(photo));\n`,
    },
    THUMBNAIL,
  ],
  [
    "a theme has a wrong field",
    { "draft/theme.ts": "const picture: object = { accent: 1 };\nexport default { picture };\n" },
    DRAFT,
  ],
  [
    "a theme has a setting of a rule that is not there",
    { "new/theme.ts": 'export default { rules: { "no-rule": "warn" } };\n' },
    DRAFT,
  ],
  [
    "a theme has a wrong option of a rule",
    {
      "theme.ts": "export default { rules: { known: { options: { most: 1 }, create: () => ({}) } } };\n",
      "new/theme.ts": 'export default { rules: { known: ["warn", { least: 1 }] } };\n',
    },
    DRAFT,
  ],
  // Each command reads all of `aula.json`.
  ["aula.json is cut", { "aula.json": AULA_JSON.slice(0, AULA_JSON.indexOf('"new"')) }, ALL],
  [
    "aula.json has a video with no music",
    { "aula.json": json(`${DRAFT_TITLE}\n          "music": false,`, DRAFT_TITLE) },
    ALL,
  ],
  ["aula.json has two videos with one localId", { "aula.json": json('"localId": "draft"', '"localId": "ready"') }, ALL],
  // The links are of the gate and of what makes a video.
  ["a video has a wrong linkId", { "aula.json": json(DRAFT_TITLE, `${DRAFT_TITLE} "linkId": "my-video",`) }, LINK],
  [
    "a new video of a project with cloud has no linkId",
    {
      "aula.json": json('"title": "Edits",', '"title": "Edits", "cloud": "https://videos.example.com",')
        .replace('"title": "Ready",', `"title": "Ready", "linkId": "${LINK_ID}",`)
        .replace('"title": "Later",', `"title": "Later", "linkId": "${LATER_LINK}",`),
    },
    LINK,
  ],
  [
    "two videos have one linkId",
    {
      "aula.json": json(DRAFT_TITLE, `${DRAFT_TITLE} "linkId": "${LINK_ID}",`).replace(
        '"title": "Ready",',
        `"title": "Ready", "linkId": "${LINK_ID}",`,
      ),
    },
    LINK,
  ],
];

test.for(CASES)("%s", { tags: ["program"], timeout: 10_000 }, async ([, edit, stops]) => {
  await using edited = await project();
  await edited.edit(edit);
  const names = stops === ALL || stops === DRAFT || "kit/side.ts" in edit ? KINDS : NAMES;
  const all = await edited.runAll(names);
  const others = names.filter((name) => !stops.includes(name));
  expect(others.map((name) => [name, all.get(name)])).toEqual(others.map((name) => [name, whole.get(name)]));
  const stopped = [...all].filter(([name]) => stops.includes(name));
  expect(stopped.filter(([, { code }]) => code !== 1)).toEqual([]);
  // `preview` draws the chapters before the thumbnail.
  expect(stopped.filter(([name, { files }]) => files.size > 0 && name !== "draft: preview")).toEqual([]);
  expect(grouped(stopped)).toMatchSnapshot();
});

test.for(MODULES.filter(([file]) => !/^(kit|new)/.test(file)))(
  "%s has a type error",
  { tags: ["program"], timeout: 10_000 },
  async ([file, uses]) => {
    await using edited = await project();
    await edited.edit({ [file]: `${FILES[file] ?? ""}${TYPE_ERROR}` });
    for (const [name, ran] of await edited.runAll(KINDS)) {
      // Each command shows the type error one time. What checks or makes a video fails, and writes no file.
      const good = whole.get(name);
      const used = uses.includes(name);
      const stops = used && /\b(check|export|build)\b/.test(name);
      const files = stops ? [] : [...(good?.files.keys() ?? [])];
      expect([name, ran.code, [...ran.files.keys()]]).toEqual([name, stops ? 1 : good?.code, files]);
      const shown = text(ran).match(/(error|warning)\[TS2322\]/g) ?? [];
      expect([name, shown]).toEqual([name, used ? [`${stops ? "error" : "warning"}[TS2322]`] : []]);
    }
  },
);

/** What the commands of `all` that do not use `draft` do. */
const withoutDraft = (all: ReadonlyMap<Name, Ran>) =>
  [...all].filter(([name]) => name === "draw" || name.startsWith("ready"));

test("a video with no chapters and no thumbnail yet", { tags: ["program"], timeout: 10_000 }, async () => {
  await using edited = await project();
  await edited.edit({
    "aula.json": json('["draft/one.ts", "draft/two.ts"]', "[]"),
    "draft/one.ts": null,
    "draft/two.ts": null,
    "draft/thumbnail.ts": null,
  });
  const all = await edited.runAll(NAMES);
  expect(withoutDraft(all)).toEqual(withoutDraft(whole));
  expect(grouped([...all].filter(([name]) => name.startsWith("draft")))).toMatchSnapshot();
});

test(
  "the forms of a command with a missing thumbnail and chapter",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using edited = await project();
    await edited.edit({ "draft/thumbnail.ts": null, "draft/two.ts": null });
    const out = edited.at("out");
    const texts: string[] = [];
    for (const args of [
      ["check", "--video", "draft", "--json"],
      ["timeline", "--video", "draft", "2"],
      ["preview", out, "--video", "draft", "2"],
      // The place of a line in a chapter, and a chapter with the thumbnail.
      ["check", "--video", "draft", "1:9"],
      ["preview", out, "--video", "draft", "1", "thumbnail"],
    ])
      texts.push(said(await aula(args, { cwd: edited.cwd, out, input: "", env: NO_PROGRAMS })));
    expect(texts.join("\n")).toMatchSnapshot();
  },
);

test("draw stops for a file that its code imports", { tags: ["program"], timeout: 10_000 }, async () => {
  await using edited = await project();
  await edited.edit({ "draft/two.ts": null, "kit/side.ts": TYPE_ERROR });
  const texts: string[] = [];
  for (const file of ["draft/two.ts", "kit/side.ts"])
    texts.push(said(await edited.run("draw", `import "./${file}";\n${SKETCH}`)));
  expect(texts.join("\n")).toMatchSnapshot();
});

test(
  "check gives the errors of a theme and of another video together",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using edited = await project();
    await edited.edit({ "ready/two.ts": `${THROW}${SECOND_CHAPTER}`, "draft/theme.ts": "" });
    expect(grouped(await edited.runAll(["check", "build"]))).toMatchSnapshot();
  },
);

test("check --json gives an error of a playlist theme one time", { tags: ["program"], timeout: 10_000 }, async () => {
  await using edited = await project();
  await edited.edit({ "new/theme.ts": THROW });
  const { cwd, at } = edited;
  const { code, stdout } = await aula(["check", "--json"], { cwd, out: at("out"), input: "", env: NO_PROGRAMS });
  expect(code).toBe(1);
  expect(JSON.parse(stdout)).toMatchObject({ errors: 1 });
  expect(stdout).toMatchSnapshot();
});

/** The first video has a theme, and the last one has music: a new seed would be a new download. */
const FIRST_AND_MUSIC = AULA_JSON.replace('"title": "Ready",', '"title": "Ready", "theme": "ready/theme.ts",').replace(
  '"title": "Later",\n          "music": false,',
  '"title": "Later",\n          "music": { "seed": "warm-field" },',
);
/** A theme with a rule that says the music of each video. */
const SAYS_MUSIC = `import type { Rule, ThemePart } from "@beff/aula";
const music: Rule = {
  summary: "The music of each video.",
  options: {},
  create: () => ({
    playlist: (videos, report) => {
      for (const { localId, place, music } of videos)
        report({ message: \`\${localId}: \${music == null ? "none" : \`\${music.seed}, \${music.bed}\`}\`, at: place });
    },
  }),
};
const theme: ThemePart = { rules: { music } };
export default theme;
`;

test(
  "the videos after a video whose theme fails keep their own thumbnail and music",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using edited = await project();
    await edited.edit({
      "aula.json": FIRST_AND_MUSIC,
      "theme.ts": SAYS_MUSIC,
      "ready/theme.ts": THROW,
      "later/thumbnail.ts": `${THROW}${thumbnailWith("")}`,
    });
    expect(grouped(await edited.runAll(["check", "build"]))).toMatchSnapshot();
  },
);

test(
  "a build after one whose first video failed saves each video with its own files",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using edited = await project();
    const build = async (cache: string): Promise<Ran> => {
      const out = edited.at("site");
      const env = { ...NO_PROGRAMS, AULA_CACHE: edited.at(cache) };
      return hashed(await aula(["build", out, "--prebuilt"], { cwd: edited.cwd, out, input: "", env }));
    };
    await newCache(edited.at("kept"));
    await newCache(edited.at("empty"));
    await edited.edit({
      "aula.json": aulaJson(
        {
          ready: { ...videoIn("ready", "one.ts"), theme: "ready/theme.ts" },
          later: { ...videoIn("later", "one.ts"), music: { seed: "warm-field" } },
        },
        {},
      ),
      "ready/theme.ts": THROW,
    });
    const { code, files } = await build("kept");
    expect([code, files.size]).toEqual([1, 0]);
    await edited.edit({ "ready/theme.ts": NO_THEME });
    const kept = await build("kept");
    expect(kept.code).toBe(0);
    expect(kept).toEqual(await build("empty"));
  },
);

test("build-cloud gives the errors of all the videos", { tags: ["program"], timeout: 10_000 }, async () => {
  await using cloud = await startCloud();
  await using edited = await project();
  await edited.edit({
    "aula.json": json('"title": "Edits",', `"title": "Edits", "cloud": "${cloud.url}",`)
      .replace('"title": "Ready",', `"title": "Ready", "linkId": "${LINK_ID}",`)
      .replace(DRAFT_TITLE, `${DRAFT_TITLE} "linkId": "AAECAwQFBgcICQoLDA0ODw",`)
      .replace('"title": "Later",', `"title": "Later", "linkId": "${LATER_LINK}",`),
  });
  const built: unknown[] = [];
  const build = async (edit: Edit): Promise<void> => {
    await edited.edit(edit);
    const { code, json: result } = await buildCloud(cloud, { cwd: edited.cwd, out: edited.at("cloud") });
    const errors = result?.result === "failed" ? result.errors : [];
    built.push([
      code,
      result?.result,
      ...errors.map(({ video, file, line, message }) => ({ video, file, line, message })),
    ]);
  };
  await build({ "draft/thumbnail.ts": null, "draft/two.ts": null });
  await build({
    "draft/thumbnail.ts": thumbnailWith(""),
    "draft/two.ts": KIT_CHAPTER,
    "ready/two.ts": `${THROW}${SECOND_CHAPTER}`,
    "draft/theme.ts": "",
  });
  // The error of the theme of a playlist is one time in the result.
  await build({ "ready/two.ts": SECOND_CHAPTER, "draft/theme.ts": NO_THEME, "new/theme.ts": THROW });
  expect(built).toMatchSnapshot();
});

// All the commands share one background process: nothing of the broken state stays in it.
test.for([
  ["draft/two.ts", "has a syntax error"],
  ["kit/side.ts", "is not there"],
  ["draft/theme.ts", "throws"],
] as const)("%s %s, and is right again", { tags: ["program"], timeout: 10_000 }, async ([file, way]) => {
  const good = FILES[file] ?? "";
  await using edited = await project();
  const names = ["draft: preview", "check", "build"] as const;
  await edited.edit({ [file]: WAYS[way](good) });
  const broken = await edited.runAll(names);
  expect([...broken.values()].map(({ code }) => code)).toEqual(names.map(() => 1));
  await edited.edit({ [file]: good });
  expect(await edited.runAll(names)).toEqual(new Map(names.map((name) => [name, whole.get(name)])));
});
