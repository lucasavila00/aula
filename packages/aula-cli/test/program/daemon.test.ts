// The process that the aula program keeps open between commands, and the isolation of a command.
import { once } from "node:events";
import * as fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";

import { expect, test } from "vitest";

import { decodePng, diff } from "../support/png.ts";
import { AULA } from "../support/program.ts";
import {
  AS_ROOT,
  aula,
  NO_PROGRAMS,
  type Ran,
  ROUNDING,
  projectIn,
  said,
  startAula,
  temporary,
  temporaryIn,
} from "../support/run.ts";

/** The parent of the folders with a socket: the path of a socket is short, and the temporary folder of macOS is long. */
const SHORT = "/tmp";

/** A temporary folder, with the daemons of the commands that `run` runs. They stop at the end. */
async function daemonFolder() {
  const temp = await temporaryIn(SHORT);
  await fs.mkdir(temp.at("run"), { mode: 0o700 });
  const env = { ...NO_PROGRAMS, XDG_RUNTIME_DIR: temp.at("run") };
  let last = 0;
  /** Runs the program file `program`. */
  const runOf = (program: string, cwd: string, args: readonly string[]): Promise<Ran> =>
    aula(args, { cwd, out: temp.at(`out-${String(++last)}`), input: "", env, program });
  const run = (cwd: string, args: readonly string[]): Promise<Ran> => runOf(AULA, cwd, args);
  /** The process id of the daemon of `program`. */
  const pid = async (program: string): Promise<number> => {
    const { stdout } = await runOf(program, temp.at("."), ["daemon", "status"]);
    return Number(/^pid (\d+)$/m.exec(stdout)?.[1]);
  };
  /** The files of the daemons whose names end with `end`. */
  const filesOf = async (end: string): Promise<string[]> => {
    const folder = temp.at("run/aula");
    const names = await fs.readdir(folder);
    return names.filter((name) => name.endsWith(end)).map((name) => path.join(folder, name));
  };
  return {
    at: temp.at,
    env,
    run,
    runOf,
    pid,
    filesOf,
    project: (name: string) => projectIn(temp.at(name), "good"),
    [Symbol.asyncDispose]: async () => {
      await run(temp.at("."), ["daemon", "stop"]);
      await temp[Symbol.asyncDispose]();
    },
  };
}

/** A project with a chapter that never ends. It prints `started` first. */
async function endless(folder: string): Promise<string> {
  await projectIn(folder, "good");
  await fs.appendFile(path.join(folder, "a-bank-in-two-columns.ts"), '\nconsole.log("started");\nfor (;;) {}\n');
  return folder;
}

/** The same program at another path, with its TypeScript. It is a hard link, so its folder is next to the program. To write
 * and remove a copy of 120 MB takes some seconds on a busy disk. */
async function otherPath() {
  const folder = await temporaryIn(path.dirname(AULA));
  const program = folder.at("aula");
  await fs.link(AULA, program);
  await fs.symlink(path.join(path.dirname(AULA), "typescript"), folder.at("typescript"));
  return { program, [Symbol.asyncDispose]: () => folder[Symbol.asyncDispose]() };
}

/** Each test starts the program some times. */
const LIMITS = { tags: ["program"], timeout: 10_000 };

const NO_DAEMON = "no aula daemon runs for this build\n";

test("aula daemon says that no daemon runs", LIMITS, async () => {
  await using daemon = await daemonFolder();
  const run = (...args: string[]) => daemon.run(daemon.at("."), ["daemon", ...args]);
  const status = said(await run("status")).replace(/^build [0-9a-f]{32,}$/m, "build <id>");
  expect(status.replace(/^typescript [\d.]+$/m, "typescript <version>")).toBe(
    `build <id>\ntypescript <version>\n${NO_DAEMON}exit 1\n`,
  );
  expect(said(await run("stop"))).toBe(`${NO_DAEMON}exit 0\n`);
  expect(said(await run("nothing"))).toBe(
    "error[wrong-argument]: aula daemon takes status or stop, and it is nothing\nfix: run `aula daemon --help`\nexit 1\n",
  );
});

test("the socket has a place in the temporary folder of this computer", LIMITS, async () => {
  await using temp = await temporary();
  const env = { ...NO_PROGRAMS, XDG_RUNTIME_DIR: "" };
  const { stderr } = await aula(["daemon", "status"], { cwd: temp.at("."), out: temp.at("out"), input: "", env });
  expect(stderr).toBe("");
});

test("a daemon has many clients, and keeps no file of its first client", LIMITS, async () => {
  await using daemon = await daemonFolder();
  const cwd = await daemon.project("project");
  // The limit of open files of a Mac, and one more file: a copy of stdout. `run` waits until no process has it.
  const limited = 'ulimit -S -n 256 && exec "$0" "$@" 3>&1';
  expect((await daemon.runOf("/bin/sh", cwd, ["-c", limited, AULA, "check"])).code).toBe(0);
  const [socket = ""] = await daemon.filesOf(".sock");
  // Each client has more than one open file in the daemon: all of them are more than the limit.
  const clients: net.Socket[] = [];
  using _ = { [Symbol.dispose]: () => clients.forEach((client) => client.destroy()) };
  for (let n = 0; n < 150; n += 1) {
    const client = net.connect(socket);
    clients.push(client);
    await once(client, "connect");
  }
  const log = socket.replace(/sock$/, "log");
  expect((await daemon.run(cwd, ["daemon", "status"])).stdout).toContain(`\nlog ${log}\n`);
  expect(said(await daemon.run(cwd, ["daemon", "stop"]))).toBe("the aula daemon stopped\nexit 0\n");
  expect(await daemon.run(cwd, ["daemon", "status"])).toMatchObject({
    code: 1,
    stdout: expect.stringContaining(NO_DAEMON),
  });
  expect(await fs.readFile(log, "utf8")).not.toContain("a client got no answer");
});

test("the code of a video has one time zone and one language", LIMITS, async () => {
  await using daemon = await daemonFolder();
  const cwd = await daemon.project("project");
  const code = `
const { timeZone, locale } = Intl.DateTimeFormat().resolvedOptions();
console.log(["here", new Date(0).getHours(), timeZone, locale].join(" "));
`;
  await fs.appendFile(path.join(cwd, "theme.ts"), code);
  const env = { ...daemon.env, TZ: "America/Sao_Paulo", LC_ALL: "pt_BR.UTF-8" };
  for (const level of ["none", "process"]) {
    const { stdout } = await aula(["check", "--isolation", level], { cwd, out: daemon.at("out"), input: "", env });
    expect(stdout).toContain("here 0 UTC en-US\n");
  }
});

test("each level gives the same answer, after each change", LIMITS, async () => {
  await using daemon = await daemonFolder();
  const cwd = await daemon.project("project");
  const chapter = path.join(cwd, "a-bank-in-two-columns.ts");
  const good = await fs.readFile(chapter, "utf8");
  const check = async () => {
    const [shared, own] = await Promise.all([
      daemon.run(cwd, ["check", "--json"]),
      daemon.run(cwd, ["check", "--json", "--isolation", "process"]),
    ]);
    expect(shared).toEqual(own);
    return shared;
  };
  const first = await check();
  expect(first.code).toBe(0);
  await fs.writeFile(chapter, `${good}\nthrow new Error("no");\n`);
  expect((await check()).code).toBe(1);
  await fs.writeFile(chapter, good);
  expect(await daemon.run(cwd, ["check", "--json"])).toEqual(first);
});

// `a_run_sees_each_change_in_the_tsc_that_is_open` (Rust) has each kind of change. Here, commands run at the same time.
test("four commands at the same time see a change of the types", LIMITS, async () => {
  await using daemon = await daemonFolder();
  const cwd = await daemon.project("project");
  const chapter = path.join(cwd, "a-bank-in-two-columns.ts");
  const uses = 'import { side } from "./side.ts";\nexport const twice: number = side;\n';
  await fs.appendFile(chapter, uses);
  for (const { side, code } of [
    { side: '"a"', code: 1 },
    { side: "1", code: 0 },
  ]) {
    await fs.writeFile(path.join(cwd, "side.ts"), `export const side = ${side};\n`);
    const [first, ...others] = await Promise.all([1, 2, 3, 4].map(() => daemon.run(cwd, ["check"])));
    expect(first?.code).toBe(code);
    for (const one of others) expect(one).toEqual(first);
  }
});

test("the commands of all projects share one daemon", LIMITS, async () => {
  await using daemon = await daemonFolder();
  const names = ["one", "two"];
  const folders = await Promise.all(names.map((name) => daemon.project(name)));
  await using other = await otherPath();
  const ran = await Promise.all(
    folders.flatMap((cwd) => [AULA, AULA, AULA, other.program].map((of) => daemon.runOf(of, cwd, ["check"]))),
  );
  for (const [at, one] of ran.entries()) {
    const stdout = `${names[Math.floor(at / 4)] ?? ""}: 1 video, 0 errors, 0 warnings, 0 notes\n`;
    expect(one).toEqual({ ...ran[0], code: 0, stdout });
  }
  const logs = await daemon.filesOf(".log");
  expect(logs).toHaveLength(1);
  const log = await fs.readFile(logs[0] ?? "", "utf8");
  expect(log.match(/ started: /g)).toHaveLength(1);
});

test("a replaced program file gets a new daemon", LIMITS, async () => {
  await using daemon = await daemonFolder();
  await using other = await otherPath();
  // The daemon answers with no check: the first check of a daemon takes long when the computer is busy.
  const pidAfter = async (program: string) => {
    const { code, stderr } = await daemon.runOf(program, daemon.at("."), ["check"]);
    expect({ code, stderr }).toEqual({ code: 1, stderr: expect.stringContaining("error[no-aula-json]") });
    return daemon.pid(AULA);
  };
  const first = await pidAfter(other.program);
  expect(await pidAfter(AULA)).toBe(first);
  // The daemon looks at the file at its path. A client of the same build at another path asks it.
  await fs.writeFile(`${other.program}-new`, "");
  await fs.rename(`${other.program}-new`, other.program);
  const second = await pidAfter(AULA);
  expect(second).toBeGreaterThan(0);
  expect(second).not.toBe(first);
});

test("a killed daemon is replaced, and its log stays", LIMITS, async () => {
  await using daemon = await daemonFolder();
  const cwd = await daemon.project("project");
  expect((await daemon.run(cwd, ["check"])).code).toBe(0);
  const first = await daemon.pid(AULA);
  const [socket = ""] = await daemon.filesOf(".sock");
  const client = net.connect(socket);
  await once(client, "connect");
  // The socket closes with ECONNRESET when the daemon did not accept it yet: that is an end too.
  const closed = new Promise((resolve) => client.on("error", () => undefined).on("close", resolve));
  process.kill(first, "SIGKILL");
  await closed;
  expect((await daemon.run(cwd, ["check"])).code).toBe(0);
  expect(await daemon.pid(AULA)).not.toBe(first);
  const [old = ""] = await daemon.filesOf(".log.old");
  expect(await fs.readFile(old, "utf8")).toContain(` started: pid ${String(first)},`);
});

test("the daemon keeps no URL of a speech server", LIMITS, async () => {
  await using daemon = await daemonFolder();
  const cwd = await daemon.project("project");
  const url = "http://127.0.0.1:9/speech/kept-between-two";
  await daemon.run(cwd, ["export", "a.mp4", "--speech-server", url, "--video", "nosuch"]);
  const [log = ""] = await daemon.filesOf(".log");
  const text = await fs.readFile(log, "utf8");
  expect(text).toContain(": aula export a.mp4 --speech-server <url> --video nosuch\n");
  expect(text).not.toContain("kept-between-two");
});

test("a stop ends a command with an error, and a command with no end stops no other", LIMITS, async () => {
  await using daemon = await daemonFolder();
  const [good, bad] = [await daemon.project("good"), await endless(daemon.at("endless"))];
  const running = await startAula(["check"], { cwd: bad, env: daemon.env, text: "started\n" });
  expect((await daemon.run(good, ["check"])).code).toBe(0);
  expect((await daemon.run(good, ["daemon", "status"])).stdout).toContain(`\nrunning: ${bad}: aula check\n`);
  expect(said(await daemon.run(good, ["daemon", "stop"]))).toBe("the aula daemon stopped\nexit 0\n");
  const { code, stderr } = await running.ended();
  const [log = ""] = await daemon.filesOf(".log");
  expect({ code, stderr }).toEqual({
    code: 1,
    stderr: expect.stringMatching(/^error: the aula daemon ended while it ran this command\n {2}the log: .*\n {4}/),
  });
  expect(stderr).toContain(`  the log: ${log}\n`);
  expect(stderr).toContain(" started: pid ");
  expect(stderr.endsWith("\n  fix: run the command again. It starts a new one.\n")).toBe(true);
});

test.for(["process", "sandbox"])("with --isolation %s, no process and no socket stay", LIMITS, async (level) => {
  await using daemon = await daemonFolder();
  const cwd = await endless(daemon.at("endless"));
  const args = ["check", "--isolation", level];
  // A command that a signal ends leaves its temporary folder.
  const env = { ...daemon.env, TMPDIR: daemon.at("tmp") };
  await fs.mkdir(env.TMPDIR);
  const running = await startAula(args, { cwd, env, text: "started\n" });
  // Only the command gets the signal. Its stdout and its stderr close when no process has them.
  running.child.kill("SIGKILL");
  await running.ended();
  expect(await fs.readdir(daemon.at("run"))).toEqual([]);
});

test("an error of --isolation or --cloud has the form of the other options", LIMITS, async () => {
  await using daemon = await daemonFolder();
  const cwd = await daemon.project("project");
  const run = async (args: readonly string[]) => said(await daemon.run(cwd, args));
  const error = (message: string, command: string) =>
    `error[wrong-argument]: ${message}\nfix: run \`aula${command} --help\`\nexit 1\n`;
  for (const [args, message, command] of [
    [["check", "--isolation", "no"], "--isolation no must be one of none, process, sandbox", " check"],
    [["check", "--isolation"], "missing <none|process|sandbox> after --isolation", " check"],
    [["install", "--cloud", "https://a.test"], "aula install takes no --cloud", " install"],
    [["build-cloud", "out", "--isolation", "none"], "aula build-cloud takes no --isolation", " build-cloud"],
    [["nope", "--isolation", "process"], "unknown command nope", ""],
  ] as const)
    expect(await run(args)).toBe(error(message, command));
});

test.skipIf(AS_ROOT)("a command that cannot use the daemon says how to run", LIMITS, async () => {
  await using daemon = await daemonFolder();
  const cwd = await daemon.project("project");
  await fs.chmod(daemon.at("run"), 0o500);
  const { code, stderr } = await daemon.run(cwd, ["check"]);
  expect({ code, stderr }).toEqual({
    code: 1,
    stderr: expect.stringMatching(
      /^error: aula cannot use its background process here: Permission denied .*\n {2}aula keeps .* through the socket .*\n {2}fix: add --isolation process to the command\. .*\n$/,
    ),
  });
  expect((await daemon.run(cwd, ["check", "--isolation", "process"])).code).toBe(0);
  expect((await daemon.run(cwd, ["check", "--help"])).code).toBe(0);
});

/** The code of a drawing, for the stdin of `aula draw`. */
const CIRCLE = 'import { AulaDrawing, m } from "@beff/aula";\nexport default AulaDrawing(() => m.Circle());\n';

test("a picture and its folder have the rights of the umask of each client", LIMITS, async () => {
  await using daemon = await daemonFolder();
  const cwd = await daemon.project("project");
  const rights = async (file: string): Promise<string> => ((await fs.stat(file)).mode & 0o777).toString(8);
  for (const [umask, ofFile, ofFolder] of [
    ["022", "644", "755"],
    ["077", "600", "700"],
  ] as const) {
    // The path is from the current folder of the client.
    const args = ["-c", `umask ${umask} && exec "$0" "$@"`, AULA, "draw", `${umask}/a.png`];
    const options = { cwd, out: daemon.at("out"), input: CIRCLE, env: daemon.env, program: "/bin/sh" };
    const file = path.join(cwd, umask, "a.png");
    expect(said(await aula(args, options))).toBe(`${file}\nexit 0\n`);
    expect([await rights(file), await rights(path.dirname(file))]).toEqual([ofFile, ofFolder]);
  }
  expect(await daemon.filesOf(".sock")).toHaveLength(1);
});

test("draw gets its stdin", LIMITS, async () => {
  await using daemon = await daemonFolder();
  const cwd = await daemon.project("project");
  const [first, ...others] = await Promise.all(
    ["none", "process", "sandbox"].map(async (level) => {
      const file = path.join(cwd, `${level}.png`);
      const args = ["draw", file, "--isolation", level];
      const drawn = await aula(args, { cwd, out: daemon.at(`out-${level}`), input: CIRCLE, env: daemon.env });
      expect(said(drawn)).toBe(`${file}\nexit 0\n`);
      return decodePng(await fs.readFile(file));
    }),
  );
  if (first == null) throw new Error("three pictures");
  for (const other of others) expect(diff(first, other, ROUNDING).count).toBe(0);
});
