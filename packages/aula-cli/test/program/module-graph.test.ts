// The clips of a chapter: each one is its own file, and the fingerprint of the chapter has each of them.
import * as fs from "node:fs/promises";

import { expect, test } from "vitest";

import { speechWav } from "../fixtures/speech-wav.ts";
import { buildCloud, type Cloud, LINKED, onlyVideo, startCloud } from "./cloud.ts";
import { aulaJson, NO_THEME, ONE_CHAPTER, videoModule, writtenProject } from "./written.ts";

const AULA = 'import { AulaChapter, embed, paragraph, say } from "@beff/aula";\n';

/** A chapter that plays the sounds `sounds`: names in the code. */
const chapterWith = (...sounds: string[]): string =>
  `AulaChapter({ id: "one", heading: say\`One\`, metaphor: "a sound", ambientMotion: "off", timeline: () => [paragraph({}, {}), say\`A sound.\`, ${sounds.map((one) => `embed\`it\`(${one}), say\`It ends.\``).join(", ")}] })`;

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

test("each clip of a chapter is its own file", { tags: ["program"], timeout: 30_000 }, async () => {
  const kit = '{ "name": "sounds", "exports": { "./*": "./*" } }';
  await using made = await writtenProject({
    "aula.json": aulaJson({}),
    "theme.ts": NO_THEME,
    "index.ts": videoModule("one", { ...ONE_CHAPTER, fields: LINKED }),
    "chapter.ts": `${AULA}import first from "sounds/a.wav";
import second from "other";
export default ${chapterWith("first", "second")};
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
