// The network of the aula program: the downloads of the voices and the speech of `aula build-cloud`, with a server of this
// machine in place of an aula-cloud install and of its speech server.
import * as fs from "node:fs/promises";
import path from "node:path";

import { expect, test } from "vitest";

import { SERVER_VOICE } from "../fixtures/speech-wav.ts";
import { buildCloud, startCloud } from "./cloud.ts";
import { aula, NO_PROGRAMS, projectIn, temporary } from "./run.ts";

/** An address that is not on this machine: only the server, as a proxy, answers for it. */
const PROXIED = "http://cloud.test";

const CHECKED = "two-columns: 0 errors, 0 warnings, 0 open moves, 0 notes\n";

/** A project whose voices come from `server`, and an asset cache that is empty at the start of each command (`cold`). */
async function online() {
  const temp = await temporary();
  const { at } = temp;
  const out = at("out");
  const cwd = await projectIn(at("good"), "good");
  const run = (args: readonly string[], cache: string, env: Readonly<Record<string, string>>) =>
    aula(args, { cwd, out, input: "", env: { AULA_CACHE: cache, ...NO_PROGRAMS, ...env } });
  const server = await startCloud();
  const setCloud = (cloud: string) =>
    fs.writeFile(
      path.join(cwd, "aula.json"),
      JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en", cloud }),
    );
  await setCloud(server.url);
  // With `cloud`, each video needs its link id.
  await fs.writeFile(path.join(cwd, "theme.ts"), 'export default { narration: { narrator: "aula/george" } };\n');
  return {
    cwd,
    out,
    run,
    server,
    setCloud,
    cold: path.join(out, "cache"),
    site: path.join(out, "site"),
    [Symbol.asyncDispose]: async () => {
      await server[Symbol.asyncDispose]();
      await temp[Symbol.asyncDispose]();
    },
  };
}

test("the files of the voices come from the server of aula.json", { tags: ["program"], timeout: 30_000 }, async () => {
  await using made = await online();
  const { run, server, cold } = made;
  const checked = await run(["check"], cold, {});
  expect({ ...checked, files: null }).toEqual({ code: 0, stdout: CHECKED, stderr: "", files: null });
  const requests = server.taken();
  expect(requests.length).toBeGreaterThan(0);
  for (const request of requests) expect(request).toMatch(/^GET \/aula-cdn\/\S+ aula $/);

  // The environment variable of a proxy.
  await made.setCloud(PROXIED);
  const proxied = await run(["check"], cold, { HTTP_PROXY: server.url });
  expect([proxied.code, proxied.stdout, proxied.stderr]).toEqual([0, CHECKED, ""]);
  expect(server.taken()).toEqual(requests.map((request) => request.replace("GET /", `GET ${PROXIED}/`)));
});

test("build --copy-cdn puts the files of the voices in the site", { tags: ["program"], timeout: 10_000 }, async () => {
  await using made = await online();
  const copied = await made.run(["build", made.site, "--copy-cdn"], made.cold, {});
  expect([copied.code, copied.stderr]).toEqual([0, ""]);
  const hosted = [...copied.files.keys()].filter((file) => file.startsWith("site/aula-cdn/"));
  expect(hosted.length).toBeGreaterThan(0);
  expect(made.server.taken()).toEqual(
    expect.arrayContaining(hosted.map((file) => `GET /${file.slice("site/".length)} aula `)),
  );
});

test("check says why a download failed", { tags: ["program"], timeout: 10_000 }, async () => {
  await using made = await online();
  const { server } = made;
  const failed = async (): Promise<string> => {
    const { code, stdout } = await made.run(["check"], made.cold, {});
    expect(code).toBe(1);
    return stdout;
  };
  server.mode = "wrong";
  expect(await failed()).toMatch(/error\[voice-download\]: .*the download has the wrong SHA-256/);
  // One try for each file, whatever the number of its readers.
  const requests = server.taken();
  expect(requests).toEqual([...new Set(requests)]);
  server.mode = "down";
  expect(await failed()).toMatch(/error\[voice-download\]: .*HTTP 503/);
  await server[Symbol.asyncDispose]();
  expect(await failed()).toMatch(/Connection refused/);
});

test(
  "build-cloud asks a speech server for the voices that are not of aula",
  {
    tags: ["program"],
    timeout: 10_000,
  },
  async () => {
    await using made = await online();
    const { server } = made;
    const narrator = (voice: string) =>
      fs.writeFile(
        path.join(made.cwd, "theme.ts"),
        `export default { narration: { narrator: "${voice}", prebuiltVoices: ["${voice}"] } };\n`,
      );
    // The hosted files are in a cache of this test, which has no speech.
    const cache = path.join(path.dirname(made.out), "cache");
    const build = async () => {
      await fs.rm(made.out, { recursive: true, force: true });
      server.taken();
      const { code, stderr, json } = await buildCloud(server, { ...made, cache });
      const asked = server.taken().filter((request) => !request.includes("/aula-cdn/"));
      return { code, stderr, result: json?.result, asked };
    };
    await narrator("acme/nobody");
    const unknown = await build();
    expect(unknown).toMatchObject({ code: 0, result: "failed", asked: ["GET /voices  "] });
    expect(unknown.stderr).toContain("prebuiltVoices: aula/george, acme/maeve");

    await narrator(SERVER_VOICE);
    server.answers = Array.from({ length: 8 }, () => [422, {}, "a bad word\n"]);
    const refused = await build();
    expect(refused).toMatchObject({ code: 0, result: "failed" });
    expect(refused.stderr).toMatch(
      /error\[sentence-refused\]: the speech server refuses the sentence "[^"]+": a bad word\n/,
    );
    server.answers = Array.from({ length: 8 }, () => [500, {}, "no money"]);
    const broken = await build();
    expect(broken).toMatchObject({ code: 0, result: "stopped" });
    expect(broken.stderr).toMatch(/error\[speech-server\]: the speech of "[^"]+" failed: HTTP 500: no money\n/);
    // The command waits for 2 minutes at most.
    server.answers = Array.from({ length: 8 }, () => [429, { "Retry-After": "121" }, "busy"]);
    expect(await build()).toMatchObject({ code: 0, result: "stopped" });

    // It asks again only after a 429.
    server.answers = [[429, { "Retry-After": "1" }, "busy"]];
    const built = await build();
    expect(built).toMatchObject({ code: 0, stderr: "", result: "built" });
    const [list, ...asked] = built.asked;
    expect(list).toBe("GET /voices  ");
    for (const one of asked)
      expect(one).toMatch(/^POST \/speech application\/json \{"voice":"acme\/maeve","text":"[^"]+"\}$/);
    expect(asked.length).toBe(new Set(asked).size + 1);
    // The cache has each sentence, so the server only gives its list.
    expect((await build()).asked).toEqual(["GET /voices  "]);
  },
);
