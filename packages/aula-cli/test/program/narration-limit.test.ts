// The limit of the narration of a video: 1 hour, by the estimate of its text.
import * as fs from "node:fs/promises";
import path from "node:path";

import { expect, test } from "vitest";

import { SERVER_VOICE } from "checkout-program/speech-wav";
import { SECRET, startCloud } from "./cloud.ts";
import { aula, cachesWith, projectIn, said, SHORT, temporary } from "checkout-program/run";

const newCache = await cachesWith("en");

/** A chapter whose paragraph has the items `items`. */
const chapter = (items: string): string => `import { AulaChapter, m, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "long",
  heading: say\`Long\`,
  metaphor: "a square",
  ambientMotion: "off",
  timeline: () => [
    paragraph(),
    say\`A square appears.\`,
    show\`a square\`\`25%\`((s) => s.play(m.FadeIn(m.Square({ sideLength: 1.5 })))),
    ${items}
  ],
});
`;

/** The short video with a voice of a speech server, and with the chapter `chapter(items)`. */
async function speaking(items: string) {
  const temp = await temporary();
  const cwd = await projectIn(temp.at("project"), "short");
  await fs.writeFile(path.join(cwd, "theme.ts"), `export default { narration: { narrator: "${SERVER_VOICE}" } };\n`);
  const json = path.join(cwd, "aula.json");
  const { chapters } = JSON.parse(await fs.readFile(json, "utf8")).playlists[0].videos[0];
  await fs.writeFile(path.join(cwd, chapters[0]), chapter(items));
  const env = { AULA_CACHE: await newCache(temp.at("cache")) };
  const server = await startCloud();
  const out = temp.at("out");
  return {
    server,
    run: (...args: string[]) => aula(args, { cwd, out, input: "", env }),
    site: ["build", path.join(out, "site"), "--prebuilt", "--speech-server", server.url + SECRET],
    [Symbol.asyncDispose]: async () => {
      await server[Symbol.asyncDispose]();
      await temp[Symbol.asyncDispose]();
    },
  };
}

test(
  "a video with 10,000 sentences is an error, and no voice speaks it",
  { tags: ["program"], timeout: 20_000 },
  async () => {
    await using made = await speaking(
      "...Array.from({ length: 10_000 }, (_, i) => (i % 10 === 0 ? [paragraph()] : []).concat(say`The square stays.`)).flat(),",
    );
    const built = await made.run(...made.site);
    expect(said(built)).toContain("error[narration-too-long]: the narration of this video is about ");
    expect(said(built)).toContain(" min; the limit is 1 hour\n");
    expect([built.code, [...built.files.keys()], made.server.spoken()]).toEqual([1, [], 0]);
    // Each command has the error.
    for (const args of [
      ["check"],
      ["timeline", "--video", SHORT],
      ["export", "a.mp4", "--video", SHORT, "--narrator", "aula/george"],
    ])
      expect(said(await made.run(...args))).toContain("error[narration-too-long]: ");
  },
);

test("one say with the same text is the same error", { tags: ["program"], timeout: 20_000 }, async () => {
  await using made = await speaking(`say\`${"The square stays. ".repeat(10_000).trim()}\`,`);
  const built = await made.run(...made.site);
  expect(said(built)).toContain("error[narration-too-long]: ");
  expect(made.server.spoken()).toBe(0);
});
