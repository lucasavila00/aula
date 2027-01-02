// The network of the aula program: the downloads of the voices and the speech of `aula build-cloud`, with a server of this
// machine in place of an aula-cloud install and of its speech server.
import * as fs from "node:fs/promises";
import path from "node:path";

import { expect, test } from "vitest";

import { SERVER_VOICE } from "../support/speech-wav.ts";
import { AULA } from "../support/program.ts";
import { buildCloud, type Cloud, startCloud } from "./cloud.ts";
import { fixtureJson, GOOD, aula, NO_PROGRAMS, projectIn, startAula, temporary, temporaryIn } from "../support/run.ts";

/** An address that is not on this machine: only the server, as a proxy, answers for it. */
const PROXIED = "http://cloud.test";

const CHECKED = "good: 1 video, 0 errors, 0 warnings\n";

/** A project whose voices come from `server`, and `cold`, which gives a new asset cache: after an
 * error, the process that all commands share can still write in the one of the command. */
async function online() {
  const temp = await temporary();
  const { at } = temp;
  const out = at("out");
  let caches = 0;
  const cwd = await projectIn(at("good"), "good");
  const run = (args: readonly string[], cache: string, env: Readonly<Record<string, string>>) =>
    aula(args, { cwd, out, input: "", env: { AULA_CACHE: cache, ...NO_PROGRAMS, ...env } });
  const server = await startCloud();
  const setCloud = (cloud: string) => fs.writeFile(path.join(cwd, "aula.json"), fixtureJson(GOOD, { cloud }));
  await setCloud(server.url);
  await fs.writeFile(path.join(cwd, "theme.ts"), 'export default { narration: { narrator: "aula/george" } };\n');
  return {
    cwd,
    out,
    run,
    server,
    setCloud,
    cold: () => at(`cold-${String((caches += 1))}`),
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
  const checked = await run(["check"], cold(), {});
  expect({ ...checked, files: null }).toEqual({ code: 0, stdout: CHECKED, stderr: "", files: null });
  const requests = server.taken();
  expect(requests.length).toBeGreaterThan(0);
  for (const request of requests) expect(request).toMatch(/^GET \/aula-cdn\/\S+ aula $/);

  // The environment variable of a proxy.
  await made.setCloud(PROXIED);
  const proxied = await run(["check"], cold(), { HTTP_PROXY: server.url });
  expect([proxied.code, proxied.stdout, proxied.stderr]).toEqual([0, CHECKED, ""]);
  expect(server.taken()).toEqual(requests.map((request) => request.replace("GET /", `GET ${PROXIED}/`)));
});

test("build --copy-cdn puts the files of the voices in the site", { tags: ["program"], timeout: 10_000 }, async () => {
  await using made = await online();
  const copied = await made.run(["build", made.site, "--copy-cdn"], made.cold(), {});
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
    const { code, stdout } = await made.run(["check"], made.cold(), {});
    expect(code).toBe(1);
    return stdout;
  };
  server.mode = "wrong";
  expect(await failed()).toMatch(/error\[voice-download\]: .*the download has the wrong SHA-256/);
  // One try for each file, whatever the number of its readers.
  const requests = server.taken();
  expect(requests).toEqual([...new Set(requests)]);
  server.mode = "down";
  expect(await failed()).toMatch(/error\[voice-download\]: .*HTTP 503\n.*fix: check the network/);
  await server[Symbol.asyncDispose]();
  expect(await failed()).toMatch(/Connection refused/);
});

test(
  "an install that does not have the files of this version is not an error of the network",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using made = await online();
    const { server, run, cold } = made;
    server.mode = "old";
    const url = server.url.replaceAll(".", "\\.");
    const version = "\\d+\\.\\d+\\.\\d+";
    const { code, stdout } = await run(["check"], cold(), {});
    expect(code).toBe(1);
    expect(stdout).toMatch(
      new RegExp(
        `error\\[voice-download\\]: cannot download \\S+ from ${url}/aula-cdn/\\S+: HTTP 404: the install at ${url} does not have the files of aula ${version}\\n` +
          `.*fix: update the install to aula ${version} first; until then, a command on your computer works with --cloud https://\\S+\\n`,
      ),
    );
    // The option of the fix, with a server that has the files.
    await using other = await startCloud();
    expect(await run(["check", "--cloud", other.url], cold(), {})).toMatchObject({ code: 0, stdout: CHECKED });
  },
);

/** `answer` for each sentence: the command asks for 8 at the same time. */
const all = (answer: Cloud["answers"][number]) => Array.from({ length: 8 }, () => answer);

/** A project of `online` with the voice `voice`, and its builds with an asset cache that has no speech at the start. */
async function spokenBy(voice: string) {
  const made = await online();
  const { server, out } = made;
  await fs.writeFile(
    path.join(made.cwd, "theme.ts"),
    `export default { narration: { narrator: "${voice}", prebuiltVoices: ["${voice}"] } };\n`,
  );
  const cache = path.join(path.dirname(out), "cache");
  return {
    server,
    cwd: made.cwd,
    cache,
    /** Starts a build that writes the folder `name`, and waits until it writes `text`. */
    start: (name: string, text: string) => {
      const to = ["--speech-server", server.url, "--cloud", server.url];
      const env = { ...NO_PROGRAMS, AULA_CACHE: cache };
      const args = ["build-cloud", path.join(path.dirname(out), name), ...to];
      return startAula(args, { cwd: made.cwd, env, text });
    },
    /** The end of a build, and the requests that the speech server got. */
    build: async (program: string) => {
      await fs.rm(out, { recursive: true, force: true });
      server.taken();
      const { code, stdout, stderr, json } = await buildCloud(server, { ...made, cache, program });
      const asked = server.taken().filter((request) => !request.includes("/aula-cdn/"));
      return { code, stdout, stderr, result: json?.result, asked };
    },
    [Symbol.asyncDispose]: () => made[Symbol.asyncDispose](),
  };
}

test(
  "build-cloud stops before the first sentence of a voice that is not there",
  {
    tags: ["program"],
    timeout: 10_000,
  },
  async () => {
    await using made = await spokenBy("acme/nobody");
    const { code, stderr, result, asked } = await made.build(AULA);
    expect({ code, result, asked }).toEqual({ code: 0, result: "failed", asked: ["GET /voices  "] });
    expect(stderr).toContain("give a voice that speaks en: aula/george, acme/maeve");
  },
);

test.each<{ answer: Cloud["answers"][number]; result: string; error: RegExp }>([
  {
    answer: [422, {}, "a bad word\n"],
    result: "failed",
    error: /error\[sentence-refused\]: the speech server refuses the sentence "[^"]+": a bad word\n/,
  },
  {
    answer: [500, {}, "no money"],
    result: "stopped",
    error: /error\[speech-server\]: the speech of "[^"]+" failed: HTTP 500: no money\n/,
  },
  // The command waits for 2 minutes at most.
  { answer: [429, { "Retry-After": "121" }, "busy"], result: "stopped", error: /error\[speech-server\]: / },
])(
  "build-cloud says who can correct an error of the speech: $answer.0",
  { tags: ["program"], timeout: 10_000 },
  async ({ answer, result, error }) => {
    await using made = await spokenBy(SERVER_VOICE);
    made.server.answers = all(answer);
    const end = await made.build(AULA);
    expect(end).toMatchObject({ code: 0, result });
    expect(end.stderr).toMatch(error);
  },
);

test(
  "build-cloud asks for a sentence again only after a 429 and a 202",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using made = await spokenBy(SERVER_VOICE);
    made.server.answers = [
      [429, { "Retry-After": "1" }, "busy"],
      [202, { "Retry-After": "1" }, "the sentence waits"],
    ];
    const built = await made.build(AULA);
    expect(built).toMatchObject({ code: 0, stderr: "", result: "built" });
    const [list, ...asked] = built.asked;
    expect(list).toBe("GET /voices  ");
    for (const one of asked)
      expect(one).toMatch(/^POST \/speech application\/json \{"voice":"acme\/maeve","text":"[^"]+","ipa":\[\]\}$/);
    expect(asked.length).toBe(new Set(asked).size + 2);
    // The cache has each sentence, so the server only gives its list.
    expect((await made.build(AULA)).asked).toEqual(["GET /voices  "]);
  },
);

/** The program at another path, for one test. Its check of the types starts only when the file `go` is there. */
async function withLateTypes() {
  const own = path.dirname(AULA);
  // A hard link needs the same disk.
  const folder = await temporaryIn(own);
  const go = folder.at("go");
  await fs.mkdir(folder.at("typescript"));
  // The end of the test ends the wait too.
  const wait = `while [ -d "${folder.at()}" ] && [ ! -e "${go}" ]; do /bin/sleep 0.01; done`;
  const script = `#!/bin/sh\n${wait}\nexec "${path.join(own, "typescript/tsc")}" "$@"\n`;
  await fs.writeFile(folder.at("typescript/tsc"), script, { mode: 0o755 });
  await fs.link(AULA, folder.at("aula"));
  return { program: folder.at("aula"), go, [Symbol.asyncDispose]: () => folder[Symbol.asyncDispose]() };
}

/** A project of `spokenBy` whose chapter has an error. */
async function wrongChapter() {
  const made = await spokenBy(SERVER_VOICE);
  const chapter = path.join(made.cwd, "a-bank-in-two-columns.ts");
  const right = await fs.readFile(chapter, "utf8");
  return {
    ...made,
    chapter,
    right,
    /** Corrects the chapter after the build `failed`: the next build asks for none of the sentences of that build. */
    asksOnce: async (failed: Awaited<ReturnType<typeof made.build>>) => {
      const [list, ...asked] = failed.asked;
      expect(list).toBe("GET /voices  ");
      expect(asked.length).toBeGreaterThan(0);
      await fs.writeFile(chapter, right);
      const built = await made.build(AULA);
      expect(built).toMatchObject({ code: 0, stderr: "", result: "built" });
      expect(built.asked.filter((request) => asked.includes(request))).toEqual([]);
    },
  };
}

test(
  "a build with an error in a drawing fails, and the next build asks for none of its sentences again",
  { tags: ["program"], timeout: 20_000 },
  async () => {
    await using made = await wrongChapter();
    const move = `m.UpdateFromAlphaFunc(sheet, (_, alpha) => {
      if (alpha > 0 && alpha < 1) throw new Error("no such frame");
    })`;
    await fs.writeFile(made.chapter, made.right.replace('m.Indicate(sheet.block("equity"))', move));
    // Only a drawing with the times of the sentences calls the function between its start and its end. These times need the
    // voice of aula, which comes after the first request for speech. So the error is always later than that request, and the
    // request waits for no drawing (docs/adr/79-speech-never-waits-for-the-checks.md).
    made.server.late = "/aula-voice/";
    const failed = await made.build(AULA);
    expect(failed).toMatchObject({ code: 0, result: "failed" });
    expect(failed.stdout).toContain("no such frame");
    await made.asksOnce(failed);
  },
);

test(
  "a build asks for speech while the check of the types works, and a type error stops it",
  { tags: ["program"], timeout: 20_000 },
  async () => {
    await using made = await wrongChapter();
    await using late = await withLateTypes();
    await fs.writeFile(made.chapter, `${made.right}\nexport const wrong: string = 1;\n`);
    const build = made.build(late.program);
    await expect.poll(() => made.server.spoken(), { timeout: 5000 }).toBeGreaterThan(0);
    await fs.writeFile(late.go, "");
    const built = await build;
    expect(built).toMatchObject({ code: 0, result: "failed" });
    expect(built.stdout).toContain("error[TS2322]");
  },
);

test("a build asks for speech while it draws a thumbnail", { tags: ["program"], timeout: 20_000 }, async () => {
  await using made = await spokenBy(SERVER_VOICE);
  // A drawing with no end: a build that waits for it never asks for speech.
  const thumbnail = `import { AulaDrawing } from "@beff/aula";\nexport default AulaDrawing(() => {\n  for (;;);\n});\n`;
  await fs.writeFile(path.join(made.cwd, "thumbnail.ts"), thumbnail);
  const { child, ended } = await made.start("one", "drawing the thumbnails");
  // The drawing keeps one core. The build first downloads the G2P into its empty cache.
  await expect.poll(() => made.server.spoken(), { timeout: 10_000 }).toBeGreaterThan(0);
  child.kill("SIGINT");
  await ended();
});

const PASSED = { code: 0, stderr: "" };

test("two builds at the same time ask for each sentence one time", { tags: ["program"], timeout: 20_000 }, async () => {
  await using made = await spokenBy(SERVER_VOICE);
  const { promise, resolve } = Promise.withResolvers<void>();
  made.server.speaks = promise;
  const builds = await Promise.all(["one", "two"].map((name) => made.start(name, "spoke 0/")));
  resolve();
  expect(await Promise.all(builds.map((build) => build.ended()))).toEqual([PASSED, PASSED]);
  const asked = made.server.taken().filter((request) => request.startsWith("POST /speech "));
  expect(asked.length).toBeGreaterThan(1);
  expect(asked).toEqual([...new Set(asked)]);
  const files = await fs.readdir(path.join(made.cache, "aula-speech"));
  expect(files.filter((file) => file.endsWith(".part"))).toEqual([]);
});

test("a build makes the speech of a build that was killed", { tags: ["program"], timeout: 20_000 }, async () => {
  await using made = await spokenBy(SERVER_VOICE);
  // The first build gets no answer.
  made.server.speaks = new Promise(() => undefined);
  const first = await made.start("one", "spoke 0/");
  await expect.poll(() => made.server.spoken(), { timeout: 5000 }).toBeGreaterThan(0);
  const second = await made.start("two", "spoke 0/");
  made.server.speaks = Promise.resolve();
  first.child.kill("SIGKILL");
  expect(await second.ended()).toEqual(PASSED);
});

test("two builds with an empty cache download each file one time", { tags: ["program"], timeout: 20_000 }, async () => {
  await using made = await spokenBy("aula/george");
  const { promise, resolve } = Promise.withResolvers<void>();
  made.server.gives = promise;
  const builds = await Promise.all(["one", "two"].map((name) => made.start(name, "loading the videos")));
  await expect.poll(() => made.server.downloads(), { timeout: 5000 }).toBeGreaterThan(0);
  resolve();
  expect(await Promise.all(builds.map((build) => build.ended()))).toEqual([PASSED, PASSED]);
  const files = made.server.taken().filter((request) => request.includes("/aula-cdn/"));
  expect(files.length).toBeGreaterThan(1);
  expect(files).toEqual([...new Set(files)]);
  const kept = await fs.readdir(path.join(made.cache, "cdn"), { recursive: true });
  expect(kept.filter((file) => file.endsWith(".part"))).toEqual([]);
});

test("a build downloads the file of a build that was killed", { tags: ["program"], timeout: 20_000 }, async () => {
  await using made = await spokenBy("aula/george");
  // The first build gets no file.
  made.server.gives = new Promise(() => undefined);
  const first = await made.start("one", "loading the videos");
  await expect.poll(() => made.server.downloads(), { timeout: 5000 }).toBeGreaterThan(0);
  const second = await made.start("two", "loading the videos");
  made.server.gives = Promise.resolve();
  first.child.kill("SIGKILL");
  expect(await second.ended()).toEqual(PASSED);
});
