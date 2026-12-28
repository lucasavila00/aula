// The files that a chapter comes from, whatever code made the chapter: the fingerprint of a chapter has each of its clips.
import * as fs from "node:fs/promises";

import { expect, test } from "vitest";

import { speechWav } from "../fixtures/speech-wav.ts";
import { buildCloud, type Cloud, LINKED, onlyVideo, startCloud } from "./cloud.ts";
import { said } from "./run.ts";
import { aulaJson, NO_THEME, ONE_CHAPTER, thumbnailWith, videoModule, writtenProject } from "./written.ts";

const AULA = 'import { type Asset, AulaChapter, embed, paragraph, say } from "@beff/aula";\n';

/** The field `timeline` of a chapter that plays the sounds `sounds`: names in the code. */
const timeline = (...sounds: string[]): string =>
  `timeline: () => [paragraph({}, {}), say\`A sound.\`, ${sounds.map((one) => `embed\`it\`(${one}), say\`It ends.\``).join(", ")}]`;

const chapterWith = (id: string, ...sounds: string[]): string =>
  `AulaChapter({ id: ${id}, heading: say\`One\`, metaphor: "a sound", ambientMotion: "off", ${timeline(...sounds)} })`;

/** The module of the chapter `name`, which the function of `kit.ts` makes. */
const madeBy = (name: string): string =>
  `import { chapterOf } from "./kit.ts";\nimport sound from "./${name}.wav";\nexport default chapterOf("${name}", sound);\n`;

/** A sound of the tone of `speechWav`, as loud as `loud`. All have one length. */
function sound(loud: number): Uint8Array {
  const wav = speechWav("a tone");
  const samples = new DataView(wav.buffer, 44);
  for (let at = 0; at < samples.byteLength; at += 2)
    samples.setInt16(at, Math.round(samples.getInt16(at, true) * loud), true);
  return wav;
}

async function fingerprints(cloud: Cloud, project: { cwd: string; out: string }): Promise<string[]> {
  return onlyVideo(await buildCloud(cloud, project)).text.chapters.map((one) => one.fingerprint);
}

test(
  "a function of another file makes a chapter, and a chapter is a copy of another one",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using made = await writtenProject({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      "index.ts": videoModule("one", {
        head: 'export { chapterOf } from "./kit.ts";',
        fields: LINKED,
        chapters: ["a", "b", "copy"].map((name) => `() => import("./${name}.ts")`).join(", "),
      }),
      "kit.ts": `${AULA}export const chapterOf = (id: string, sound: Asset) => ${chapterWith("id", "sound")};\n`,
      "a.ts": madeBy("a"),
      "b.ts": madeBy("b"),
      "copy.ts": `${AULA}import a from "./a.ts";
import sound from "./copy.wav";
export default { ...a, id: "copy", ${timeline("sound")} };
`,
    });
    for (const name of ["a", "b", "copy"]) await fs.writeFile(made.at(`project/${name}.wav`), sound(0.5));
    await using cloud = await startCloud();
    const first = await fingerprints(cloud, made);
    await fs.writeFile(made.at("project/b.wav"), sound(1));
    const second = await fingerprints(cloud, made);
    expect(second.map((one, at) => one === first[at])).toEqual([true, false, true]);
    await fs.writeFile(made.at("project/copy.wav"), sound(1));
    const third = await fingerprints(cloud, made);
    expect(third.map((one, at) => one === second[at])).toEqual([true, true, false]);

    // Another module imports a chapter: the error names the module of the chapter, and not that of the function.
    await made.write({ "thumbnail.ts": thumbnailWith('import "./b.ts";') });
    expect(said(await made.run(["check"]))).toContain(
      "the chapter module b.ts loads with the entry of the site: an import statement in thumbnail.ts imports it",
    );
  },
);

test("each clip of a chapter is its own file", { tags: ["program"], timeout: 30_000 }, async () => {
  const kit = '{ "name": "sounds", "exports": { "./*": "./*" } }';
  await using made = await writtenProject({
    "aula.json": aulaJson({}),
    "theme.ts": NO_THEME,
    "index.ts": videoModule("one", { ...ONE_CHAPTER, fields: LINKED }),
    "chapter.ts": `${AULA}import first from "sounds/a.wav";
import second from "other";
export default ${chapterWith('"one"', "first", "second")};
`,
    // Two versions of one package, each with a file of the same name.
    "node_modules/sounds/package.json": kit,
    "node_modules/other/package.json": '{ "name": "other", "main": "./index.js" }',
    "node_modules/other/index.js": 'export { default } from "sounds/a.wav";\n',
    "node_modules/other/node_modules/sounds/package.json": kit,
  });
  const write = async (first: Uint8Array, second: Uint8Array): Promise<void> => {
    await fs.writeFile(made.at("project/node_modules/sounds/a.wav"), first);
    await fs.writeFile(made.at("project/node_modules/other/node_modules/sounds/a.wav"), second);
  };
  await using cloud = await startCloud();
  await write(sound(0.5), sound(1));
  const ran = await buildCloud(cloud, made);
  expect([...ran.files.keys()].filter((name) => name.endsWith(".wav"))).toHaveLength(2);
  // The same two sounds, in the other order.
  await write(sound(1), sound(0.5));
  const [after] = await fingerprints(cloud, made);
  expect(after).not.toBe(onlyVideo(ran).text.chapters[0]?.fingerprint);
});
