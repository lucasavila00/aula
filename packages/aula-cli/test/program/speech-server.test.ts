// `--speech-server` of `aula build --prebuilt` and of `aula export`: a voice that is not of aula, on the computer of a person.
import * as fs from "node:fs/promises";
import path from "node:path";

import { expect, test } from "vitest";

import { SERVER_VOICE } from "../fixtures/speech-wav.ts";
import { EXPIRED, SECRET, startCloud } from "./cloud.ts";
import { SHORT, aula, cachesWith, projectIn, said, temporary } from "./run.ts";

const newCache = await cachesWith("en");

/** The short video with the voice `voice`, a speech server, and an asset cache with no speech. */
async function speaking(voice: string) {
  const temp = await temporary();
  const cwd = await projectIn(temp.at("project"), "short");
  // Two short sentences: an export draws and encodes each frame of the video.
  const chapter = path.join(cwd, "a-cup-shrinks.ts");
  const text = await fs.readFile(chapter, "utf8");
  await fs.writeFile(
    chapter,
    text.replace("A cup appears and waits. Then it shrinks to the upper right.", "Look. Go."),
  );
  await fs.writeFile(path.join(cwd, "theme.ts"), `export default { narration: { narrator: "${voice}" } };\n`);
  const out = temp.at("out");
  const AULA_CACHE = await newCache(temp.at("cache"));
  const server = await startCloud();
  /** The end of a command, and the requests that the server got. */
  const run = async (
    args: readonly string[],
    url: string | null | undefined,
    env?: Readonly<Record<string, string>> | null | undefined,
  ) => {
    server.taken();
    const option = url == null ? [] : ["--speech-server", url];
    const ran = await aula([...args, ...option], { cwd, out, input: "", env: { AULA_CACHE, ...env } });
    return { ...ran, asked: server.taken() };
  };
  return {
    server,
    url: server.url + SECRET,
    build: (url: string | null | undefined, env?: Readonly<Record<string, string>> | null | undefined) =>
      run(["build", path.join(out, "site"), "--prebuilt"], url, env),
    export: (url: string | null | undefined, ...args: string[]) =>
      run(["export", path.join(out, "a.mp4"), "--video", SHORT, "--fps", "30", ...args], url),
    [Symbol.asyncDispose]: async () => {
      await server[Symbol.asyncDispose]();
      await temp[Symbol.asyncDispose]();
    },
  };
}

const LIST = `GET ${SECRET}/voices  `;

test(
  "build and export speak a voice of the server, and ask for a sentence one time",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using made = await speaking(SERVER_VOICE);
    const built = await made.build(made.url);
    expect([built.code, built.stderr]).toEqual([0, ""]);
    expect(String(built.files.get(`site/${SHORT}/index.html`))).toContain('"name":"Maeve"');
    const [list, ...sentences] = built.asked;
    expect(list).toBe(LIST);
    expect(sentences).toHaveLength(4);
    for (const one of sentences) expect(one).toContain(`POST ${SECRET}/speech application/json {"voice":"acme/maeve"`);
    // The name of a kept sentence has the version of the voice, which is in the list.
    expect((await made.build(made.url)).asked).toEqual([LIST]);
    const exported = await made.export(made.url);
    expect([exported.code, exported.stderr, [...exported.files.keys()]]).toEqual([0, "", ["a.mp4"]]);
    expect(exported.asked).toEqual([LIST]);
    // A voice of aula needs no server.
    const own = await made.export(made.url, "--narrator", "aula/george");
    expect([own.code, own.stderr, own.asked]).toEqual([0, "", []]);
  },
);

test("the requests use the proxy of the person", { tags: ["program"], timeout: 20_000 }, async () => {
  await using made = await speaking(SERVER_VOICE);
  // The server answers as the proxy of an address that is not on this machine.
  const far = "http://cloud.test";
  const proxied = await made.build(far + SECRET, { HTTP_PROXY: made.server.url });
  expect([proxied.code, proxied.stderr]).toEqual([0, ""]);
  expect(proxied.asked).toHaveLength(5);
  for (const one of proxied.asked) expect(one).toContain(` ${far}${SECRET}/`);
  // An address of `NO_PROXY` gets the request itself.
  const direct = await made.build(made.url, { HTTP_PROXY: "http://127.0.0.1:9", NO_PROXY: "127.0.0.1" });
  expect([direct.code, direct.stderr, direct.asked]).toEqual([0, "", [LIST]]);
});

test("export gives the video the voice of --narrator", { tags: ["program"], timeout: 20_000 }, async () => {
  await using made = await speaking("aula/george");
  const refused = await made.export(null, "--narrator", SERVER_VOICE);
  expect(said(refused)).toContain(
    "error[voice-not-live]: this computer cannot speak acme/maeve: it is a voice of aula-cloud\n",
  );
  const done = await made.export(made.url, "--narrator", SERVER_VOICE);
  expect([done.code, done.stderr]).toEqual([0, ""]);
  expect(done.stdout).toContain(", voice acme/maeve");
  expect(done.asked).toHaveLength(5);
  const unknown = await made.export(made.url, "--narrator", "acme/nobody");
  expect([unknown.code, unknown.stderr]).toEqual([
    1,
    `error[voice-not-on-server]: the video one-frame-streak has the voice acme/nobody, but the speech server does not have it
fix: give one of these voices: aula/george, acme/maeve\n`,
  ]);
});

test(
  "the requests that run at an error end, and their sentences are kept",
  { tags: ["program"], timeout: 20_000 },
  async () => {
    await using made = await speaking(SERVER_VOICE);
    // The first request gets this answer when the other three requests run too.
    made.server.together = 4;
    made.server.answers = [[500, {}, "no voice today"]];
    const failed = await made.export(made.url);
    expect(said(failed)).toContain("failed: HTTP 500: no voice today\n");
    expect(failed.asked).toHaveLength(5);
    const again = await made.export(made.url);
    expect([again.code, again.stderr]).toEqual([0, ""]);
    // The list of the voices, and the sentence that failed.
    expect(again.asked).toHaveLength(2);
  },
);

test("an error of the server has its text, and not the URL", { tags: ["program"], timeout: 10_000 }, async () => {
  await using made = await speaking(SERVER_VOICE);
  const { server } = made;
  const errors = [
    await made.build(server.url + EXPIRED),
    await made.export(server.url + EXPIRED),
    await made.export(`${server.url}/speech/unknown`),
    await made.export(EXPIRED),
  ].map((ran) => said(ran));
  // The URL expires before the command asks for the first sentence.
  server.answers = Array.from({ length: 4 }, () => [410, {}, "This narration URL expired on 3 January."]);
  expect(said(await made.export(made.url))).toMatch(
    /failed: HTTP 410: This narration URL expired on 3 January\.\nfix: ask for a new URL, then run the command again\n/,
  );
  await server[Symbol.asyncDispose]();
  errors.push(said(await made.export(made.url)));
  expect(errors.join("\n").replaceAll(server.url, "<server>")).toMatchInlineSnapshot(`
    "project: 1 video, 0 errors, 0 warnings, 0 open moves, 0 notes
    error[speech-server]: the speech server gave no list of its voices: HTTP 410: This narration URL expired on 3 January. Ask an admin of the install for a new one. (/…/voices)
    fix: ask for a new URL, then run the command again
    exit 1

    project: 1 video, 0 errors, 0 warnings, 0 open moves, 0 notes
    error[speech-server]: the speech server gave no list of its voices: HTTP 410: This narration URL expired on 3 January. Ask an admin of the install for a new one. (/…/voices)
    fix: ask for a new URL, then run the command again
    exit 1

    project: 1 video, 0 errors, 0 warnings, 0 open moves, 0 notes
    error[speech-server]: the speech server gave no list of its voices: HTTP 404
    fix: ask for a new URL, then run the command again
    exit 1

    error[speech-server]: --speech-server is not a URL
    fix: give the whole URL of the speech server, with http:// or https://
    exit 1

    project: 1 video, 0 errors, 0 warnings, 0 open moves, 0 notes
    error[speech-server]: the speech server gave no list of its voices: error sending request for url (<server>/…/voices): client error (Connect): tcp connect error: Connection refused (os error 111)
    fix: correct the speech server, or ask the person who runs it, then run the command again
    exit 1
    "
  `);
});
