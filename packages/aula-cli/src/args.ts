// The one table of the commands of `aula`: for each command its arguments, its options and its
// description. The parser, the list of the commands and the help of each command come from it,
// so no command parses its own arguments. Each argument error has one form and one hint
// (`run \`aula <command> --help\``). This module does no I/O: cli.ts prints what it returns.

import { DEFAULT_NARRATION_LANGUAGE, NARRATION_LANGUAGES } from "@beff/aula";
import { wrongArgument } from "aula-engine";

/** An argument of a command, in its place on the command line. */
interface Argument {
  /** The name in the usage line, such as `<folder>` or `<chapter>[:<line>]`. */
  name: string;
  /** `required` (the default), `optional` (one, or none) or `repeated` (any number, last). */
  kind?: "optional" | "repeated" | null | undefined;
  about: string;
}

/** An option: a flag, or an option with a value (`value` names it, such as `<id>`). */
interface Option {
  value?: string | null | undefined;
  /** The value is a whole number. */
  number?: boolean | null | undefined;
  /** The values the option takes, as written on the command line. */
  choices?: readonly string[] | null | undefined;
  about: string;
}

export const OPTIONS = {
  "--json": { about: "print the result as one JSON object" },
  "--video": {
    value: "<id>",
    about: "the video of a series, by the id of AulaVideo({ id })",
  },
  "--srt": { value: "<file.srt>", about: "also write the captions to this SRT file" },
  "--resolution": {
    value: "<720|1080|1440|2160>",
    number: true,
    choices: ["720", "1080", "1440", "2160"],
    about: "the height of the exported video in pixels; its width is the height × 16 / 9 (default: 720)",
  },
  "--fps": {
    value: "<30|60>",
    number: true,
    choices: ["30", "60"],
    about: "the frame rate of the exported video (default: 60)",
  },
  "--notice": {
    value: "<text>",
    about:
      "the text of the notice of this file, in place of theme.picture.notice of the video (default: the notice of the theme)",
  },
  "--include-drafts": {
    about:
      "keep the videos with draft: true (default: skip them; site only hides them, so remove its import from the entry module of aula.json to leave a video out)",
  },
  "--voice": {
    value: "<voice>",
    about:
      "the narrator of the run: aula/aula or phonon/<name> (default: the narrator of the theme of the video: theme.narration.narrator)",
  },
  "--port": { value: "<port>", number: true, about: "the port to listen on (default: a free port)" },
  "--host": {
    value: "<host>",
    about: "the host to listen on (default: 127.0.0.1; 0.0.0.0 listens on all interfaces)",
  },
  "--base": {
    value: "<path>",
    about: "pin the site to a base path such as /aula/ (default: the site works at any path)",
  },
  "--copy-assets": {
    about:
      "put the voice files and the music stems that the videos use in the site, so it needs no host of aula (default: the page loads them from aula's hosts)",
  },
  "--no-guides": {
    about: "leave out the dashed guide of the safe area from the stills (default: draw it)",
  },
  "--language": {
    value: "<language>",
    // The declared narration languages other than the default one, from the one registry
    // (`NARRATION_LANGUAGES` of `aula-engine`): a new language joins the flag by its row.
    choices: Object.keys(NARRATION_LANGUAGES).filter((language) => language !== DEFAULT_NARRATION_LANGUAGE),
    about:
      "the language of the phonemes: pt-BR is eSpeak NG pt-br and es-419 is eSpeak NG es-419, each through misaki 0.9.4 EspeakG2P, and it takes no folder (default: British English)",
  },
} as const satisfies Readonly<Record<`--${string}`, Option>>;

/** The name of an option. */
export type OptionName = keyof typeof OPTIONS;

/** A command: its arguments and options in the order of its usage line, a one-line summary for
 * the list of the commands, and the description of its help. */
interface Command {
  arguments: readonly Argument[];
  options: readonly OptionName[];
  summary: string;
  description: string;
}

const FOLDER: Argument = {
  name: "<folder>",
  about:
    "the folder of an index.ts: its default export is one video (AulaVideo) or a series (AulaSeries); . is the current folder",
};

const ONE_VIDEO =
  "It needs one video: on a series, give --video <id>. <chapter>[:<line>] limits it to a chapter, or to the paragraph that holds that line of the chapter module.";

const CHAPTER_LINE: Argument = {
  name: "<chapter>[:<line>]",
  kind: "repeated",
  about: "a chapter id, such as double-the-side; with :<line>, only the paragraph that holds that line",
};

/** The commands, in the order of the list and of docs/agents/cli.md. */
export const COMMANDS = {
  check: {
    arguments: [
      FOLDER,
      {
        name: "<chapter>",
        kind: "repeated",
        about: "a chapter id, such as double-the-side: only the findings of these chapters (title is not a chapter)",
      },
    ],
    options: ["--video", "--json", "--include-drafts"],
    summary: "The gate: every check that draws no frames, on each video of the folder.",
    description:
      "The gate: every check that draws no frames, on each video of the folder in order. It prints only the findings, a note for each word whose reading is not clear, and the count line. A series prints its progress and a short summary on stderr, and checks its videos at the same time. With --video <id>, it checks only that video, loaded from the series module the folder gives, so the base and warningsAreErrors of the series apply, and chapters are allowed with it; with no --video, a series is checked every video, with no chapters.",
  },
  timeline: {
    arguments: [FOLDER, CHAPTER_LINE],
    options: ["--json", "--video", "--include-drafts"],
    summary: "The video as text, for the agent: each item with its line and second, and the findings of check.",
    description: `The video as text, for the agent: the metaphor and camera mode of each chapter, each paragraph, say, move and embed with its line, second and note, each finding of check under its item, the notes, the pace, and the count line of check. ${ONE_VIDEO}`,
  },
  preview: {
    arguments: [FOLDER, { name: "<out>", about: "the folder of the pictures" }, CHAPTER_LINE],
    options: ["--video", "--include-drafts", "--no-guides"],
    summary: "The pictures: PNG stills of each move, motion stills and contact sheets.",
    description: `The pictures: PNG stills of each move, motion stills and contact sheets of each chapter. It prints the errors that stop it or the paths of the sheets, then the count line (run timeline to see the findings). ${ONE_VIDEO}`,
  },
  export: {
    arguments: [FOLDER, { name: "<file.mp4>", about: "the video file to write" }],
    options: ["--srt", "--notice", "--resolution", "--fps", "--video", "--include-drafts", "--voice"],
    summary: "The video file to send to a person, never a check: narrated in this run.",
    description:
      "The video file to send to a person: narrated in this run, H.264 at 1280x720 and 60 fps by default (--resolution <720|1080|1440|2160> gives the height in pixels, its width × 16 / 9; --fps <30|60> gives the frame rate) and AAC-LC at 48 kHz, with the captions as a subtitle track. It needs ffmpeg. It is only to give a file to a person, never a check: use check, timeline, preview or web. It needs one video: on a series, give --video <id>.",
  },
  web: {
    arguments: [FOLDER],
    options: ["--port", "--host", "--include-drafts"],
    summary: "The web app of the videos of the folder: the page narrates in the browser.",
    description:
      "The web app of the videos of the folder, in the order of the series. The page narrates in the browser. When a file changes, it builds the video again.",
  },
  site: {
    arguments: [FOLDER, { name: "<out>", about: "the folder of the website" }],
    options: ["--base", "--include-drafts", "--copy-assets"],
    summary: "A website of the videos of the folder, as plain files for any static host.",
    description:
      "A website of the videos of the folder (as aula web): the files that index.ts imports with their packages, and the web app, as plain files in <out> for any static host. The title is the title of index.ts.",
  },
  tokens: {
    arguments: [{ name: "<folder>", kind: "optional", about: "a video: read the texts with its lexicon" }],
    options: ["--language", "--video", "--include-drafts"],
    summary: "Kokoro v1.0's token ids of texts: for training data, and to test a reading.",
    description:
      'Kokoro v1.0\'s token ids of texts, for training data: it reads JSON lines {"id"?, "text"} on stdin, and writes {"id"?, "batches": [{"phonemes", "ids"}]} on stdout, one batch for each model run. With a folder, it reads the texts with the lexicon of the video: the phonemes that the narrator reads, to test a reading. --language pt-BR uses eSpeak NG pt-br and --language es-419 uses eSpeak NG es-419, each through misaki 0.9.4 EspeakG2P, and it takes no folder.',
  },
} as const satisfies Readonly<Record<string, Command>>;

/** The name of a command. */
export type CommandName = keyof typeof COMMANDS;

const isCommand = (name: string): name is CommandName => Object.hasOwn(COMMANDS, name);
const NAMES: readonly CommandName[] = Object.keys(COMMANDS).filter(isCommand);

/** The names of the commands, in the order of the table. */
export const commandNames = (): readonly CommandName[] => NAMES;

const isOption = (name: string): name is OptionName => Object.hasOwn(OPTIONS, name);

/** The parsed command line after the command. */
export interface Args {
  /** The arguments, in their order. Their number fits the table. */
  positional: string[];
  values: Map<string, number | string>;
  /** The options with no value that the command line has. */
  flags: Set<string>;
}

/** The text of an option in a usage line: `[--json]`, `[--video <id>]`. */
function optionText(name: OptionName): string {
  const option: Option = OPTIONS[name];
  return option.value == null ? `[${name}]` : `[${name} ${option.value}]`;
}

/** The text of an argument in a usage line: `<folder>`, `[<folder>]`, `[<chapter> ...]`. */
function argumentText(argument: Argument): string {
  if (argument.kind === "optional") return `[${argument.name}]`;
  if (argument.kind === "repeated") return `[${argument.name} ...]`;
  return argument.name;
}

/** The usage line of `command`: `aula check <folder> [<chapter> ...] [--json] …`. */
export function usageLine(command: CommandName): string {
  const { arguments: args, options } = COMMANDS[command];
  return ["aula", command, ...args.map(argumentText), ...options.map(optionText)].join(" ");
}

/** `text` in lines of at most `width` characters (a longer word stays whole), each after `indent`. */
function wrap(text: string, width: number, indent: string): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line !== "" && indent.length + line.length + 1 + word.length > width) {
      lines.push(indent + line);
      line = word;
    } else line = line === "" ? word : `${line} ${word}`;
  }
  if (line !== "") lines.push(indent + line);
  return lines;
}

const WIDTH = 80;

/** Two columns: each name, and its text wrapped after the widest name. */
function columns(rows: readonly (readonly [string, string])[]): string[] {
  const at = Math.max(...rows.map(([name]) => name.length)) + 4;
  return rows.flatMap(([name, about]) => {
    const [first = "", ...more] = wrap(about, WIDTH, " ".repeat(at));
    return [`  ${name.padEnd(at - 2)}${first.slice(at)}`, ...more];
  });
}

const EXIT = "Errors make the exit code 1. Warnings do not change it.";

/** The help of `command` (`aula <command> --help`): its usage line, its description, its
 * arguments and its options. */
export function commandHelp(command: CommandName): string {
  const { arguments: args, options, description } = COMMANDS[command];
  return [
    usageLine(command),
    "",
    ...wrap(description, WIDTH, ""),
    "",
    "Arguments:",
    ...columns(args.map((argument) => [argument.name, argument.about])),
    "Options:",
    ...columns(
      options.map((name): [string, string] => {
        const option: Option = OPTIONS[name];
        return [option.value == null ? name : `${name} ${option.value}`, option.about];
      }),
    ),
    "",
    EXIT,
  ].join("\n");
}

/** The list of the commands (`aula help`): the usage line and the summary of each. */
export function commandList(): string {
  return [
    "aula: storyboard-first narrated aula videos.",
    "",
    ...wrap(
      "Each command reads <folder>/index.ts: one video or a series of videos. <chapter> is a chapter id, such as double-the-side. Messages name the lines of the chapter modules (file:line:col).",
      WIDTH,
      "",
    ),
    "",
    ...NAMES.flatMap((name) => [usageLine(name), ...wrap(COMMANDS[name].summary, WIDTH, "    ")]),
    "",
    "Run `aula <command> --help` for the arguments and the options of a command.",
    "Run `aula --version` for the version.",
    EXIT,
  ].join("\n");
}

/** The hint of each argument error of `command`. */
const hint = (command: CommandName | undefined | null): string =>
  command == null ? "run `aula --help`" : `run \`aula ${command} --help\``;

/** An argument error of `command`, with the one hint. */
const argumentError = (command: CommandName | undefined | null, message: string) =>
  wrongArgument(message, hint(command));

/** Parses the arguments after `command` with its row of the table. Throws the argument errors. */
export function parseArgs(command: CommandName, argv: readonly string[]): Args {
  const row: Command = COMMANDS[command];
  const args: Args = { positional: [], values: new Map(), flags: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (!(arg.startsWith("-") && arg.length > 1)) {
      args.positional.push(arg);
      continue;
    }
    if (!isOption(arg)) throw argumentError(command, `unknown option ${arg}`);
    if (!row.options.includes(arg)) throw argumentError(command, `aula ${command} takes no ${arg}`);
    if (args.flags.has(arg) || args.values.has(arg)) throw argumentError(command, `${arg} is given two times`);
    const option: Option = OPTIONS[arg];
    if (option.value == null) {
      args.flags.add(arg);
      continue;
    }
    i += 1;
    const value = argv[i];
    if (value == null) throw argumentError(command, `missing ${option.value} after ${arg}`);
    if (option.number === true && !/^[0-9]+$/.test(value))
      throw argumentError(command, `${arg} ${value} is not a number`);
    if (option.choices != null && !option.choices.includes(value))
      throw argumentError(command, `${arg} ${value} must be one of ${option.choices.join(", ")}`);
    args.values.set(arg, option.number === true ? Number(value) : value);
  }
  const required = row.arguments.filter((argument) => argument.kind == null);
  const missing = required[args.positional.length];
  if (missing != null) throw argumentError(command, `missing ${missing.name}`);
  const most = row.arguments.some((argument) => argument.kind === "repeated") ? Infinity : row.arguments.length;
  const extra = args.positional[most];
  if (extra != null) throw argumentError(command, `unexpected argument ${extra}`);
  return args;
}

/** What a command line asks for: a text to print (with its exit code: 1 on stderr), the version,
 * or a command to run with its arguments. */
export type CommandLine =
  | { kind: "print"; text: string; error: boolean }
  | { kind: "version" }
  | { kind: "run"; command: CommandName; args: Args };

const HELP = ["help", "--help", "-h"];

/** The command of a help or a run: throws `unknown command`. */
function commandOf(name: string): CommandName {
  if (isCommand(name)) return name;
  if (name.startsWith("-")) throw argumentError(undefined, `unknown option ${name}`);
  throw argumentError(undefined, `unknown command ${name}`);
}

/** Reads the whole command line (the arguments after `aula`). With no command, it is the list of
 * the commands as an error: a call with nothing to do. Throws the argument errors. */
export function commandLine(argv: readonly string[]): CommandLine {
  const [first, ...rest] = argv;
  if (first == null) return { kind: "print", text: commandList(), error: true };
  if (HELP.includes(first)) {
    const [name, extra] = rest;
    if (extra != null) throw argumentError(undefined, `unexpected argument ${extra}`);
    return { kind: "print", text: name == null ? commandList() : commandHelp(commandOf(name)), error: false };
  }
  if (first === "--version" || first === "-V") {
    const [extra] = rest;
    if (extra != null) throw argumentError(undefined, `unexpected argument ${extra}`);
    return { kind: "version" };
  }
  const command = commandOf(first);
  if (rest.includes("--help") || rest.includes("-h"))
    return { kind: "print", text: commandHelp(command), error: false };
  return { kind: "run", command, args: parseArgs(command, rest) };
}

/** The required argument at `index` of `args`: `parseArgs` checked that it is there. */
export function argumentAt(args: Args, index: number): string {
  const value = args.positional[index];
  if (value == null) throw new Error(`no argument ${String(index)}: parseArgs checks the arguments`);
  return value;
}
