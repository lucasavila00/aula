// `aula dev` of the aula program: the answers of its server, the changes of the files, and its end.
import { spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { createInterface } from "node:readline";
import { buffer } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";

import type { SiteListJson } from "aula-engine";
import { expect, test } from "vitest";

import { AULA } from "../program.ts";
import { aula, NO_PROGRAMS, repositoryIn, temporary } from "./run.ts";
import { startServer } from "./server.ts";
import { aulaJson, NO_THEME, videoModule, writtenRepository } from "./written.ts";

/** Sends a request with the target `target` as it is (`fetch` changes a path with `..`): the answer when
 * its headers came. */
async function open(port: number, method: string, target: string): Promise<http.IncomingMessage> {
  const answered = Promise.withResolvers<http.IncomingMessage>();
  http.request({ host: "127.0.0.1", port, method, path: target, agent: false }, answered.resolve).end();
  return await answered.promise;
}

/** The answer to a request, with all its body. */
async function ask(port: number, method: string, target: string) {
  const response = await open(port, method, target);
  return { status: response.statusCode, headers: response.headers, body: String(await buffer(response)) };
}

/** The headers of cross-origin isolation, which a static host cannot send. */
const ISOLATED = {
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-embedder-policy": "require-corp",
  "cross-origin-resource-policy": "same-origin",
};

test(
  "aula dev serves the site and tells the page about each change",
  { tags: ["program"], timeout: 120_000 },
  async () => {
    await using temp = await temporary();
    const cwd = await repositoryIn(temp.at("good"), "good");
    const chapter = path.join(cwd, "a-bank-in-two-columns.ts");
    const source = await fs.readFile(chapter, "utf8");
    const child = spawn(AULA, ["dev"], {
      cwd,
      env: { ...process.env, ...NO_PROGRAMS },
      stdio: ["ignore", "pipe", "pipe"],
    });
    await using _stopped = { [Symbol.asyncDispose]: async () => void child.kill("SIGKILL") };
    const closed = once(child, "close");
    const lines: string[] = [];
    const errors: string[] = [];
    createInterface({ input: child.stderr }).on("line", (line) => errors.push(line));
    const out = createInterface({ input: child.stdout });
    out.on("line", (line) => lines.push(line));
    await once(out, "line");
    const port = Number(/:(\d+)\//.exec(lines[0] ?? "")?.[1]);

    const events = await open(port, "GET", "/changes");
    expect(events.headers).toMatchObject({
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      ...ISOLATED,
    });
    const parts = events.setEncoding("utf8").iterator();
    /** The next event of the stream. */
    const event = async (): Promise<unknown> => (await parts.next()).value;
    expect(await event()).toBe(": watching\n\n");
    // A client that goes away: the next event goes to the others only.
    const left = await open(port, "GET", "/changes");
    left.destroy();

    /** The files of the site that the root page names now, and the code of the chapters of its video. Each file
     * has its own headers, and `HEAD` gives the length of `GET`. */
    const site = async (): Promise<{ files: readonly string[]; code: string }> => {
      const root = await ask(port, "GET", "/");
      expect(root).toMatchObject({
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache", ...ISOLATED },
      });
      const list = /site-[0-9a-f]{8}\.json/.exec(root.body)?.[0] ?? "";
      const read: SiteListJson = JSON.parse((await ask(port, "GET", `/${list}`)).body);
      if (read._tag === "Left") throw new Error("the site has errors");
      const { files } = read.right;
      let code = "";
      for (const file of files) {
        const head = await ask(port, "HEAD", `/${file}`);
        // The name of a file has its hash, except for a page.
        const cache = /(^|\/)(index\.html|llms\.txt)$/.test(file) ? "no-cache" : "public, max-age=31536000, immutable";
        expect({ file, ...head }).toMatchObject({
          file,
          status: 200,
          headers: { "cache-control": cache, ...ISOLATED },
          body: "",
        });
        if (!file.startsWith("two-columns/code/")) continue;
        const { headers, body } = await ask(port, "GET", `/${file}`);
        expect(headers["content-length"]).toBe(head.headers["content-length"]);
        if (file.endsWith(".js")) code += body;
      }
      return { files, code };
    };
    const first = await site();
    expect(first.files).toEqual(expect.arrayContaining([expect.stringMatching(/^aula-cdn\/aula-voice\/models\//)]));
    expect(first.code).toContain("it owes deposits.");
    const status = async (method: string, target: string) => (await ask(port, method, target)).status;
    expect({
      head: await status("HEAD", "/"),
      video: await status("GET", "/two-columns/?a=1#b"),
      none: await status("GET", "/none.js"),
      above: await status("GET", "/../aula.json"),
      aboveEncoded: await status("GET", "/..%2Faula.json"),
      post: await status("POST", "/"),
      options: await status("OPTIONS", "/changes"),
    }).toMatchInlineSnapshot(`
      {
        "above": 404,
        "aboveEncoded": 404,
        "head": 200,
        "none": 404,
        "options": 404,
        "post": 404,
        "video": 200,
      }
    `);

    /** Writes `text` in the file `at`, which is or becomes the chapter, and waits for the event. */
    const change = async (text: string, at: string): Promise<void> => {
      await fs.writeFile(at, text);
      if (at !== chapter) await fs.rename(at, chapter);
      expect(await event()).toBe("data: changed\n\n");
    };
    await change(source.replace("it owes deposits.", "it owes money."), chapter);
    expect((await site()).code).toContain("it owes money.");
    // A chapter that does not compile: the page shows its error.
    await change(source.replace("AulaChapter({", "AulaChapter(({"), chapter);
    expect((await site()).code).toContain(`new Error('Expected ")" but found ";"')`);
    // As an editor that writes a new file and renames it.
    await change(source, `${chapter}~`);
    expect(await site()).toEqual(first);

    child.kill("SIGINT");
    expect(await closed).toEqual([0, null]);
    expect(await event()).toBeUndefined();
    expect(errors).toEqual([]);
    const changed = expect.stringMatching(/^aula dev: two-columns changed: .*a-bank-in-two-columns\.ts$/);
    expect(lines).toEqual([
      `aula dev: open http://127.0.0.1:${String(port)}/ in a browser (Ctrl-C stops it)`,
      changed,
      changed,
      changed,
    ]);
  },
);

/** The entry module of a series of the videos `ids`. */
const series = (ids: readonly string[]): string => `import { AulaSeries } from "@beff/aula";
${ids.map((id) => `import ${id} from "./${id}/index.ts";`).join("\n")}
export default AulaSeries({ id: "all", title: "All", videos: [${ids.join(", ")}] });
`;

test(
  "aula dev names the videos that a change adds, moves and takes away",
  { tags: ["program"], timeout: 60_000 },
  async () => {
    const none = { head: "", fields: "", chapters: "" };
    await using written = await writtenRepository({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      "index.ts": series(["one", "two"]),
      ...Object.fromEntries(["one", "two", "three"].map((id) => [`${id}/index.ts`, videoModule(id, none)])),
    });
    const child = spawn(AULA, ["dev", "--host", "0.0.0.0"], { cwd: written.cwd, stdio: ["ignore", "pipe", "ignore"] });
    await using _stopped = { [Symbol.asyncDispose]: async () => void child.kill("SIGKILL") };
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    /** The next line that `aula dev` prints. */
    const line = async (): Promise<unknown> => (await lines.next()).value;
    const first = String(await line());
    expect(first).toMatch(/^aula dev: open http:\/\/127\.0\.0\.1:\d+\/ in a browser \(listening on 0\.0\.0\.0\)/);
    // The first change comes after the first build.
    expect((await ask(Number(/:(\d+)\//.exec(first)?.[1]), "GET", "/")).status).toBe(200);
    const said: unknown[] = [];
    for (const ids of [
      ["one", "two", "three"],
      ["two", "one", "three"],
      ["two", "one"],
    ]) {
      await written.write({ "index.ts": series(ids) });
      said.push(await line(), await line());
    }
    expect(said).toMatchInlineSnapshot(`
      [
        "aula dev: video added: three",
        "aula dev: changed, no video uses it: index.ts",
        "aula dev: the list of videos changed: order",
        "aula dev: changed, no video uses it: index.ts",
        "aula dev: video removed: three",
        "aula dev: changed, no video uses it: index.ts",
      ]
    `);
  },
);

test("a port that is in use is an error", { tags: ["program"], timeout: 60_000 }, async () => {
  await using temp = await temporary();
  const cwd = await repositoryIn(temp.at("good"), "good");
  await using server = await startServer(async (_request, response) => void response.end());
  const { port } = new URL(server.url);
  const busy = await aula(["dev", "--port", port], { cwd, out: temp.at("out"), input: "", env: NO_PROGRAMS });
  expect({ ...busy, files: busy.files.size }).toEqual({
    code: 1,
    stdout: "",
    stderr: expect.stringMatching(/EADDRINUSE/),
    files: 0,
  });
});

test(
  "the first signal lets aula dev finish its build, and the second one ends it",
  { tags: ["program"], timeout: 60_000 },
  async () => {
    await using temp = await temporary();
    const cwd = await repositoryIn(temp.at("good"), "good");
    const child = spawn(AULA, ["dev"], { cwd, stdio: ["ignore", "pipe", "ignore"] });
    const closed = once(child, "close");
    // The server listens, and the first build starts.
    await once(child.stdout, "data");
    child.kill("SIGINT");
    await sleep(100);
    child.kill("SIGINT");
    expect(await closed).toEqual([null, "SIGINT"]);
  },
);
