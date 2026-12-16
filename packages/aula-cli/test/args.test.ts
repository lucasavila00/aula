// The table of the commands (args.ts): for each command of the table, its help, and each
// argument error in its one form. No test needs a root. The command table of
// docs/agents/cli.md has the usage line of each command, so the docs and the CLI agree.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, test } from "vitest";

import {
  type CommandLine,
  type CommandName,
  COMMANDS,
  commandHelp,
  commandLine,
  commandList,
  type OptionName,
  OPTIONS,
  parseArgs,
  usageLine,
} from "../src/args.ts";

const ROOT = new URL("../../../", import.meta.url);

/** The names of the commands, in the order of the table. */
const NAMES = Object.keys(COMMANDS).filter((name): name is CommandName => Object.hasOwn(COMMANDS, name));

/** Expects that the command line `argv` fails with one wrong-argument error: `message` and `hint`. */
function expectFails(argv: readonly string[], message: string, hint: string): void {
  expect(() => commandLine(argv)).toThrow(
    expect.objectContaining({ diagnostics: [expect.objectContaining({ code: "wrong-argument", message, hint })] }),
  );
}

/** A value for each required argument of `command`. */
const required = (command: keyof typeof COMMANDS): string[] =>
  COMMANDS[command].arguments.filter((argument) => !("kind" in argument)).map((_, i) => `a${String(i)}`);

/** An option with its value, when it takes one (`1`, which is also a port, or its first choice). */
const withValue = (option: OptionName): string[] => {
  const entry = OPTIONS[option];
  if (!("value" in entry)) return [option];
  return [option, "choices" in entry ? (entry.choices[0] ?? "1") : "1"];
};

const ALL_OPTIONS = [...new Set(NAMES.flatMap((name): readonly OptionName[] => COMMANDS[name].options))];

describe.each(NAMES)("aula %s", (command) => {
  const hint = `run \`aula ${command} --help\``;

  test("--help, -h and help <command> print the usage of the command", () => {
    const help: CommandLine = { kind: "print", text: commandHelp(command), error: false };
    expect(commandLine([command, "--help"])).toEqual(help);
    expect(commandLine([command, "-h"])).toEqual(help);
    expect(commandLine(["help", command])).toEqual(help);
    // Help wins over the errors of the other arguments.
    expect(commandLine([command, "-j", "--help"])).toEqual(help);
    const text = commandHelp(command);
    expect(text.split("\n")[0]).toBe(usageLine(command));
    for (const argument of COMMANDS[command].arguments) expect(text).toContain(`  ${argument.name}`);
    for (const option of COMMANDS[command].options) expect(text).toContain(`  ${option}`);
    // One layout: each line after the usage line fits in 80 columns.
    for (const line of text.split("\n").slice(1)) expect(line.length).toBeLessThanOrEqual(80);
  });

  test("each required argument left out is missing <name>", () => {
    const names = COMMANDS[command].arguments.filter((argument) => !("kind" in argument)).map((a) => a.name);
    names.forEach((name, i) => {
      expectFails([command, ...required(command).slice(0, i)], `missing ${name}`, hint);
    });
    expect(commandLine([command, ...required(command)])).toMatchObject({ kind: "run", command });
  });

  test("an unknown option and a repeated option are errors", () => {
    const base = [command, ...required(command)];
    expectFails([...base, "--nosuch"], "unknown option --nosuch", hint);
    expectFails([...base, "-j"], "unknown option -j", hint);
    for (const option of COMMANDS[command].options) {
      expect(commandLine([...base, ...withValue(option)])).toMatchObject({ kind: "run" });
      expectFails([...base, ...withValue(option), ...withValue(option)], `${option} is given two times`, hint);
    }
  });

  test("each option of another command is an error", () => {
    const own: readonly string[] = COMMANDS[command].options;
    const foreign = ALL_OPTIONS.filter((each) => !own.includes(each));
    // Each command lacks some option of another one.
    expect(foreign.length).toBeGreaterThan(0);
    for (const option of foreign) {
      expectFails([command, ...required(command), ...withValue(option)], `aula ${command} takes no ${option}`, hint);
    }
  });
});

/** The commands with no repeated argument: they take at most one value for each argument. */
const BOUNDED = NAMES.filter((name) =>
  COMMANDS[name].arguments.every((argument) => !("kind" in argument) || argument.kind !== "repeated"),
);

test.each(BOUNDED)("aula %s: an extra argument is unexpected", (command) => {
  const full = COMMANDS[command].arguments.map((_, i) => `a${String(i)}`);
  expect(commandLine([command, ...full])).toMatchObject({ kind: "run", command });
  expectFails([command, ...full, "extra"], "unexpected argument extra", `run \`aula ${command} --help\``);
});

describe("aula", () => {
  test("no command is the list of the commands as an error; help and --help print it", () => {
    expect(commandLine([])).toEqual({ kind: "print", text: commandList(), error: true });
    for (const help of ["help", "--help", "-h"])
      expect(commandLine([help])).toEqual({ kind: "print", text: commandList(), error: false });
    for (const name of NAMES) expect(commandList()).toContain(`${usageLine(name)}\n`);
  });

  test("every usage line gives its options in the order of OPTIONS", () => {
    const order = Object.keys(OPTIONS);
    for (const name of NAMES) {
      const options: readonly string[] = COMMANDS[name].options;
      expect(options).toEqual(order.filter((option) => options.includes(option)));
    }
  });

  test("--version and -V ask for the version", () => {
    expect(commandLine(["--version"])).toEqual({ kind: "version" });
    expect(commandLine(["-V"])).toEqual({ kind: "version" });
  });

  test("an unknown command or option, and help of an unknown command", () => {
    const hint = "run `aula --help`";
    expectFails(["script"], "unknown command script", hint);
    // `aula script` is gone: `aula timeline` is the text view.
    expect(() => commandLine(["script", "."])).toThrow("unknown command script");
    expectFails(["help", "script"], "unknown command script", hint);
    expectFails(["help", "check", "x"], "unexpected argument x", hint);
    expectFails(["--version", "x"], "unexpected argument x", hint);
    expectFails(["-j"], "unknown option -j", hint);
  });

  test("a value: a missing value and a port that is not a number", () => {
    const hint = "run `aula web --help`";
    expectFails(["web", "--port"], "missing <port> after --port", hint);
    expectFails(["web", "--port", "x"], "--port x is not a number", hint);
    expect(parseArgs("web", ["--port", "8080", "--host", "0.0.0.0"])).toEqual({
      positional: [],
      values: new Map<string, number | string>([
        ["--port", 8080],
        ["--host", "0.0.0.0"],
      ]),
      flags: new Set(),
    });
  });

  test("no command takes a folder: --root <folder> names the root", () => {
    for (const command of NAMES) {
      expect(usageLine(command)).not.toContain("<folder>");
      expect(commandHelp(command)).toContain("  --root <folder>");
      expect(parseArgs(command, [...required(command), "--root", "fixtures"]).values.get("--root")).toBe("fixtures");
    }
    expectFails(["web", "fixtures"], "unexpected argument fixtures", "run `aula web --help`");
    expect(commandList()).not.toContain("--root");
  });

  test("tokens --language takes en, pt-BR or es, in one list", () => {
    const hint = "run `aula tokens --help`";
    expectFails(["tokens", "--language", "en-GB"], "--language en-GB must be one of en, pt-BR, es", hint);
    expect(parseArgs("tokens", ["--language", "en"]).values.get("--language")).toBe("en");
    expect(parseArgs("tokens", ["--language", "pt-BR"]).values.get("--language")).toBe("pt-BR");
    expect(parseArgs("tokens", ["--language", "es"]).values.get("--language")).toBe("es");
  });

  test("export --resolution and --fps take only their choices, as numbers", () => {
    const hint = "run `aula export --help`";
    expectFails(
      ["export", "b.mp4", "--resolution", "999"],
      "--resolution 999 must be one of 720, 1080, 1440, 2160",
      hint,
    );
    expectFails(["export", "b.mp4", "--fps", "24"], "--fps 24 must be one of 30, 60", hint);
    expectFails(["export", "b.mp4", "--resolution", "x"], "--resolution x is not a number", hint);
    expect(parseArgs("export", ["b.mp4", "--resolution", "1080", "--fps", "30"])).toEqual({
      positional: ["b.mp4"],
      values: new Map<string, number | string>([
        ["--resolution", 1080],
        ["--fps", 30],
      ]),
      flags: new Set(),
    });
  });

  test("the command table of docs/agents/cli.md has the usage line of each command, in order", () => {
    const doc = readFileSync(new URL("docs/agents/cli.md", ROOT), "utf8");
    const section = doc.split("\n## Commands\n")[1]?.split("\n## ")[0] ?? "";
    const lines = section
      .split("\n")
      .filter((line) => line.startsWith("| [`"))
      .map((line) => /^\| \[`([^`]+)`\]/.exec(line)?.[1]);
    expect(lines).toEqual(NAMES.map(usageLine));
  });

  test("the entry point: bare aula, --version and check --help", { timeout: 60_000 }, async () => {
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    const run = (args: string[]) =>
      new Promise<{ code: number | null | undefined; stdout: string; stderr: string }>((resolve) => {
        const child = spawn("node", [cli, ...args], { cwd: fileURLToPath(ROOT), stdio: ["ignore", "pipe", "pipe"] });
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
        child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
        child.on("close", (code) => resolve({ code, stdout, stderr }));
      });
    const manifest: { version: string } = JSON.parse(
      readFileSync(new URL("packages/aula-cli/package.json", ROOT), "utf8"),
    );
    const [bare, version, help] = await Promise.all([run([]), run(["--version"]), run(["check", "--help"])]);
    expect(bare).toEqual({ code: 1, stdout: "", stderr: `${commandList()}\n` });
    expect(version).toEqual({ code: 0, stdout: `${manifest.version}\n`, stderr: "" });
    expect(help).toEqual({ code: 0, stdout: `${commandHelp("check")}\n`, stderr: "" });
  });
});
