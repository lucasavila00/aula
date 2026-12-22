// `aula dev` of `run(args, host)`: this sends the same requests to the server of a host and to the one of
// the Node CLI, changes the same files, stops both, and compares all that they gave. commands.ts says who
// gives the host.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import * as fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { buffer } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";

import type { SiteListJson } from "aula-engine";

import { startServer } from "./server.ts";
import { type Command, NODE_CLI } from "../../program.ts";
import { compareRan, NO_PROGRAMS, ran, repositoryIn } from "./ways.ts";

type Env = Readonly<Record<string, string>>;

/** An answer: its headers without the time. */
interface Got {
  status: number | null | undefined;
  headers: http.IncomingHttpHeaders;
  body: string;
}

/** Sends a request with the target `target` as it is (`fetch` changes a path with `..`): the answer when
 * its headers came. */
async function open(port: number, method: string, target: string): Promise<http.IncomingMessage> {
  const answered = Promise.withResolvers<http.IncomingMessage>();
  http.request({ host: "127.0.0.1", port, method, path: target, agent: false }, answered.resolve).end();
  return await answered.promise;
}

const headersOf = ({ headers: { date: _date, ...headers } }: http.IncomingMessage): http.IncomingHttpHeaders => headers;

/** The answer to a request, with all its body. */
async function ask(port: number, method: string, target: string): Promise<Got> {
  const response = await open(port, method, target);
  return {
    status: response.statusCode,
    headers: headersOf(response),
    body: (await buffer(response)).toString("latin1"),
  };
}

/** `got` with the SHA-256 of a long body. */
const short = (got: Got): Got =>
  got.body.length < 2000 ? got : { ...got, body: createHash("sha256").update(got.body).digest("hex") };

/** What a server of `aula dev` gave to one use of it. */
interface Used {
  code: unknown;
  signal: unknown;
  /** The first event of the stream, the end of it after the stop, and its headers. */
  opened: unknown;
  end: unknown;
  eventHeaders: http.IncomingHttpHeaders;
  /** The site at the start; then, for each change, the event and the site. */
  steps: { event: unknown; site: Record<string, Got> }[];
  lines: string[];
  errors: string[];
}

/** Starts `aula dev` of `command` in `cwd`, uses its server as a person does, and gives all that came. */
async function used([program, ...given]: Command, cwd: string, env: Env): Promise<Used> {
  const chapter = path.join(cwd, "a-bank-in-two-columns.ts");
  const source = await fs.readFile(chapter, "utf8");
  const child = spawn(program, [...given, "dev"], {
    cwd,
    env: { ...process.env, ...env },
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
  const parts = events.setEncoding("utf8").iterator();
  /** The next event of the stream. */
  const event = async (): Promise<unknown> => (await parts.next()).value;
  const opened = await event();
  // A client that goes away: the next event goes to the others only.
  const left = await open(port, "GET", "/changes");
  left.destroy();

  /** The pages, the site list and the bundle of the video, and paths that are not there. */
  const site = async (): Promise<Record<string, Got>> => {
    const got: Record<string, Got> = {};
    const get = async (method: string, target: string): Promise<string> => {
      const answered = await ask(port, method, target);
      got[`${method} ${target}`] = short(answered);
      return answered.body;
    };
    const list = /site-[0-9a-f]{8}\.json/.exec(await get("GET", "/"))?.[0] ?? "";
    const read: SiteListJson = JSON.parse(await get("GET", `/${list}`));
    for (const file of read._tag === "Right" ? read.right.files : []) {
      await get("HEAD", `/${file}`);
      if (/two-columns|aula-voice/.test(file)) await get("GET", `/${file}`);
    }
    await get("HEAD", "/");
    await get("GET", "/two-columns/?a=1#b");
    await get("GET", "/none.js");
    await get("GET", "/..%2Faula.json");
    await get("GET", "/../aula.json");
    await get("POST", "/");
    await get("OPTIONS", "/changes");
    return got;
  };
  const steps: Used["steps"] = [{ event: null, site: await site() }];
  /** Writes `text` in the file `at`, which is or becomes the chapter: the event and the site after it. */
  const change = async (text: string, at: string): Promise<void> => {
    await fs.writeFile(at, text);
    if (at !== chapter) await fs.rename(at, chapter);
    steps.push({ event: await event(), site: await site() });
  };
  await change(source.replace("it owes deposits.", "it owes money."), chapter);
  await change(source.replace("AulaChapter({", "AulaChapter(({"), chapter);
  // As an editor that writes a new file and renames it.
  await change(source, `${chapter}~`);

  child.kill("SIGINT");
  const [code, signal] = await closed;
  const end = await event();
  const port0 = (line: string): string => line.replaceAll(String(port), "<port>");
  return {
    code,
    signal,
    end,
    opened,
    eventHeaders: headersOf(events),
    steps,
    lines: lines.map(port0),
    errors: errors.map(port0),
  };
}

/** Compares `aula dev` on `host` with that of the Node CLI. It throws at the first difference. */
export async function compareDev(host: Command): Promise<void> {
  await using work = await fs.mkdtempDisposable(path.join(await fs.realpath(os.tmpdir()), "aula-bare-"));
  const good = await repositoryIn(path.join(work.path, "good"), "good");

  const expected = await used(NODE_CLI, good, {});
  const { code, signal, errors, opened, steps } = expected;
  assert.deepEqual({ code, signal, errors, opened }, { code: 0, signal: null, errors: [], opened: ": watching\n\n" });
  assert.equal(steps[1]?.event, "data: changed\n\n");
  assert.equal(steps[0]?.site["GET /"]?.status, 200);
  assert.ok(steps[0].site["GET /"].headers["cross-origin-embedder-policy"]);
  assert.deepEqual(await used(host, good, NO_PROGRAMS), expected);

  // A port that is in use.
  await using server = await startServer(async (_request, response) => void response.end());
  const args = ["dev", "--port", new URL(server.url).port];
  const given = { cwd: good, out: path.join(work.path, "out"), input: "" };
  const busy = await ran(NODE_CLI, args, { ...given, env: {} });
  assert.equal(busy.code, 1);
  assert.match(busy.stderr, /EADDRINUSE/);
  compareRan("aula dev of a port in use", await ran(host, args, { ...given, env: NO_PROGRAMS }), busy);
}

/** The first signal lets `aula dev` finish its build, and the second one ends the program. */
async function stopTwice([program, ...given]: Command): Promise<void> {
  await using work = await fs.mkdtempDisposable(path.join(await fs.realpath(os.tmpdir()), "aula-bare-"));
  const good = await repositoryIn(path.join(work.path, "good"), "good");
  const child = spawn(program, [...given, "dev"], { cwd: good, stdio: ["ignore", "pipe", "ignore"] });
  const closed = once(child, "close");
  // The server listens, and the first build starts.
  await once(child.stdout, "data");
  child.kill("SIGINT");
  await sleep(100);
  child.kill("SIGINT");
  assert.deepEqual(await closed, [null, "SIGINT"]);
}

if (import.meta.main) {
  const [host] = process.argv.slice(2);
  if (host == null) throw new Error("usage: node dev.ts <program>");
  await compareDev([host]);
  await stopTwice([host]);
  console.log("aula dev is that of the Node CLI");
}
