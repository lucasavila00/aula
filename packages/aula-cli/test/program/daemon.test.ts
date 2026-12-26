// The process that the aula program keeps open between commands, and what is the same in each process.
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs/promises";
import { type Socket, connect, createServer } from "node:net";
import path from "node:path";

import { expect, test } from "vitest";

import { AULA } from "../program.ts";
import { aula, NO_PROGRAMS, repositoryIn, said, temporary, temporaryIn } from "./run.ts";

/** The parent of the folders with a socket: the path of a socket is short, and the temporary folder of macOS is long. */
const SHORT = "/tmp";

const NO_DAEMON = "no aula daemon runs for this build";

/** The variables of a computer with no `XDG_RUNTIME_DIR`, as each Mac: the sockets are in the folder `temp`. */
const without = (temp: string) => ({ ...NO_PROGRAMS, XDG_RUNTIME_DIR: "", TMPDIR: temp });

/** A daemon of the program file `program`, which a test started as a command does. */
interface Started {
  child: ChildProcess;
  /** The path of its socket, in the folder that `without(temp)` gives. */
  socket: string;
  /** It closes when no process has the pipe that the daemon got from its client. */
  pipeOfClient: Promise<unknown>;
  [Symbol.dispose]: () => void;
}

/** Starts the daemon of `program` as a command does: its stdin is a socket that listens. It has the limit of open files
 * of a Mac, and one more open file of its client. */
async function startDaemon(program: string, temp: string): Promise<Started> {
  const run = { cwd: temp, out: path.join(temp, "out"), input: "", env: without(temp) };
  const build = /^build ([0-9a-f]{32,})$/m.exec((await aula(["daemon", "status"], run)).stdout)?.[1] ?? "";
  const socket = path.join(temp, `aula-${String(process.getuid?.())}`, `daemon-${build.slice(0, 16)}.sock`);
  // Node removes the path on which a server listened when the server closes, so the socket gets its name after `listen`.
  const listened = path.join(temp, "listened");
  const server = createServer().listen(listened);
  await once(server, "listening");
  await fs.rename(listened, socket);
  // Node gives a child only a stream that it can read, and no server: the child gets the number of the open file.
  const { fd }: { fd: number } = Reflect.get(server, "_handle");
  await using log = await fs.open(path.join(temp, "log"), "w");
  const limited = 'ulimit -S -n 256 && exec "$0" "$@"';
  const child = spawn("/bin/sh", ["-c", limited, program, "daemon", "run", socket], {
    cwd: temp,
    env: { ...process.env, ...without(temp) },
    stdio: [fd, "ignore", log.fd, "pipe"],
  });
  server.close();
  const pipe = child.stdio[3];
  if (pipe == null) throw new Error("the daemon has no pipe");
  // A stream that nobody reads does not end.
  const pipeOfClient = once(pipe, "close");
  if ("resume" in pipe) pipe.resume();
  return { child, socket, pipeOfClient, [Symbol.dispose]: () => void child.kill("SIGKILL") };
}

test("aula daemon says that no daemon runs", { tags: ["program"] }, async () => {
  await using temp = await temporaryIn(SHORT);
  const run = (...args: string[]) =>
    aula(["daemon", ...args], {
      cwd: temp.at("."),
      out: temp.at("out"),
      input: "",
      env: { ...NO_PROGRAMS, XDG_RUNTIME_DIR: temp.at(".") },
    });
  const status = said(await run("status")).replace(/^build [0-9a-f]{32,}$/m, "build <id>");
  expect(status.replace(/^typescript [\d.]+$/m, "typescript <version>")).toBe(`build <id>
typescript <version>
${NO_DAEMON}
exit 1
`);
  expect(said(await run("stop"))).toBe(`${NO_DAEMON}\nexit 0\n`);
  expect(said(await run("nothing"))).toBe("error: aula daemon takes status or stop\nexit 1\n");
});

test("the socket has a place in the temporary folder of this computer", { tags: ["program"] }, async () => {
  await using temp = await temporary();
  const env = { ...NO_PROGRAMS, XDG_RUNTIME_DIR: "" };
  const { stderr } = await aula(["daemon", "status"], { cwd: temp.at("."), out: temp.at("out"), input: "", env });
  expect(stderr).toBe("");
});

test("a daemon starts, says its status and stops", { tags: ["program"], timeout: 20_000 }, async () => {
  await using temp = await temporaryIn(SHORT);
  const run = async (...args: string[]) =>
    said(await aula(args, { cwd: temp.at("."), out: temp.at("out"), input: "", env: without(temp.at(".")) }));
  using daemon = await startDaemon(AULA, temp.at("."));
  // The caller of its client waits for the end of this pipe.
  await daemon.pipeOfClient;
  // Each client has more than one open file in the daemon: all of them are more than the limit of a Mac.
  const clients: Socket[] = [];
  using _ = { [Symbol.dispose]: () => clients.forEach((client) => client.destroy()) };
  for (let n = 0; n < 150; n += 1) {
    const client = connect(daemon.socket);
    clients.push(client);
    await once(client, "connect");
  }
  const log = daemon.socket.replace(/sock$/, "log");
  expect(await run("daemon", "status")).toContain(`\npid ${String(daemon.child.pid)}\nlog ${log}\nexit 0\n`);
  const ended = once(daemon.child, "exit");
  expect(await run("daemon", "stop")).toBe("the aula daemon stopped\nexit 0\n");
  expect(await ended).toEqual([0, null]);
  expect(await run("daemon", "status")).toContain(`\n${NO_DAEMON}\nexit 1\n`);
  expect(await fs.readFile(temp.at("log"), "utf8")).not.toContain("a client got no answer");
});

// A daemon looks at its program file each 10 seconds.
test("a daemon ends when a new program file replaces its own", { tags: ["program"], timeout: 30_000 }, async () => {
  await using temp = await temporaryIn(SHORT);
  const program = temp.at("aula");
  await fs.copyFile(AULA, program);
  using daemon = await startDaemon(program, temp.at("."));
  await daemon.pipeOfClient;
  const ended = once(daemon.child, "exit");
  // As `pnpm build:aula` and npm do: a new file, and not new bytes in the old one.
  await fs.copyFile(AULA, temp.at("new"));
  await fs.rename(temp.at("new"), program);
  expect(await ended).toEqual([0, null]);
  expect(await fs.readFile(temp.at("log"), "utf8")).toContain("ended: the program file was replaced\n");
  await expect(fs.access(daemon.socket)).rejects.toThrow("ENOENT");
  // macOS starts no program with a wrong signature.
  const [code] = await once(spawn(program, ["--commit"], { stdio: "ignore" }), "exit");
  expect(code).toBe(0);
});

test("the code of a video has one time zone and one language", { tags: ["program"] }, async () => {
  await using temp = await temporary();
  const cwd = await repositoryIn(temp.at("repository"), "good");
  const code = `
const { timeZone, locale } = Intl.DateTimeFormat().resolvedOptions();
console.log(["here", new Date(0).getHours(), timeZone, locale].join(" "));
`;
  await fs.appendFile(path.join(cwd, "index.ts"), code);
  const env = { ...NO_PROGRAMS, TZ: "America/Sao_Paulo", LC_ALL: "pt_BR.UTF-8" };
  const { stdout } = await aula(["check"], { cwd, out: temp.at("out"), input: "", env });
  expect(stdout).toContain("here 0 UTC en-US\n");
});
