// The fingerprint of a chapter has each of its clips, in their order.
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

async function fingerprint(cloud: Cloud, project: { cwd: string; out: string }): Promise<string> {
  return onlyVideo(await buildCloud(cloud, project))
    .text.chapters.map((one) => one.fingerprint)
    .join();
}

test("two clips change places: the fingerprint changes", { tags: ["program"], timeout: 30_000 }, async () => {
  await using made = await writtenProject({
    "aula.json": aulaJson({}),
    "theme.ts": NO_THEME,
    "index.ts": videoModule("one", { ...ONE_CHAPTER, fields: LINKED }),
    "chapter.ts": `${AULA}import first from "./a.wav";
import second from "./b.wav";
export default ${chapterWith("first", "second")};
`,
  });
  const write = async (first: Uint8Array, second: Uint8Array): Promise<void> => {
    await fs.writeFile(made.at("project/a.wav"), first);
    await fs.writeFile(made.at("project/b.wav"), second);
  };
  await using cloud = await startCloud();
  await write(sound(0.5), sound(1));
  const before = await fingerprint(cloud, made);
  await write(sound(1), sound(0.5));
  expect(await fingerprint(cloud, made)).not.toBe(before);
});
