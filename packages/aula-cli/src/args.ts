// The one table of the commands of `aula`: for each command its arguments, its options and its
// description. The parser, the list of the commands and the help of each command come from it,
// so no command parses its own arguments. Each argument error has one form and one hint
// (`run \`aula <command> --help\``). This module does no I/O: cli.ts prints what it returns.

import { type CommandName, wrongArgument } from "aula-engine";

/** An argument of a command, in its place on the command line. */
interface Argument {
  /** The name in the usage line, such as `<out>` or `<chapter>[:<line>]`. */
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
  "--repository": { value: "<folder>", about: "read the aula.json of this folder (default: the current folder)" },
  "--video": {
    value: "<id>",
    about: "the video of a series, by the id of AulaVideo({ id })",
  },
  "--json": { about: "print the result as one JSON object" },
  "--json-metadata": {
    value: "<file>",
    about: "build: write the metadata file for a host, with the snapshot, to <file>",
  },
  "--narrator-url": {
    value: "<url>",
    about: "narrate: the base URL of the narration service of the host",
  },
  "--thumbnails": {
    value: "<folder>",
    about: "build: write a PNG of each video into <folder>/<id>.png",
  },
  "--snapshot": {
    value: "<file>",
    about: "write the snapshot JSON of each checked video and its chapters to <file> (check only)",
  },
  "--dry-run": { about: "print what the command would do, and change nothing" },
  "--no-guides": {
    about: "leave out the dashed guide of the safe area from the stills (default: draw it)",
  },
  "--captions": {
    value: "<picture|track|srt|off>",
    choices: ["picture", "track", "srt", "off"],
    about:
      "track: a clean picture and a subtitle track in the MP4, on by default, for a site that shows its own captions; picture: draw the captions in the picture, as the player shows them (theme.captions); srt: a clean picture and an SRT file next to the MP4, with its name; off: no captions (default: track)",
  },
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
  "--voice": {
    value: "<voice>",
    about:
      "the voice of the run: aula/<name> or phonon/<name> (default: the initial narrator, theme.narration.narrator)",
  },
  "--host-url": {
    value: "<url>",
    about: "export: for a host, the base URL that gives the speech and keeps the chapter videos",
  },
  "--base": {
    value: "<path>",
    about: "pin the site to a base path such as /aula/ (default: the site works at any path)",
  },
  "--copy-cdn": {
    about:
      "put the voice files and the music stems that the page uses in aula-cdn/ of the site, so it needs no host of aula (default: the page loads them from aula's CDN)",
  },
  "--prebuilt": {
    about:
      "the build makes the sound of each video in each voice of theme.narration.prebuiltVoices (default: only the initial narrator), and the page only plays the files (default: the browser speaks)",
  },
  "--language": {
    // The tag of a language of the engine's catalog: the engine's `tokens-language` checks it.
    value: "<language>",
    about: "the language of the phonemes, needed with no --video: en (British English), pt-BR or es",
  },
} as const satisfies Readonly<Record<`--${string}`, Option>>;

/** The name of an option. */
export type OptionName = keyof typeof OPTIONS;

/** The options that every command takes. Only the help of each command lists them, not its
 * usage line. */
const repositoryOptions = (command: CommandName): readonly OptionName[] =>
  command === "narrate" ? [] : ["--repository"];

/** A command: its arguments and options in the order of its usage line, the options that it
 * needs (`required`), a one-line summary for the list of the commands, and the description of its
 * help. */
interface Command {
  arguments: readonly Argument[];
  options: readonly OptionName[];
  required?: readonly OptionName[] | null | undefined;
  summary: string;
  description: string;
}

const ONE_VIDEO =
  "It needs one video: on a series, give --video <id>. <chapter>[:<line>] limits it to a chapter, or to the paragraph that holds that line of the chapter module.";

const CHAPTER_LINE: Argument = {
  name: "<chapter>[:<line>]",
  kind: "repeated",
  about:
    "the number of a chapter (1 is the first, 0 the title card); with :<line>, only the paragraph that holds that line",
};

/** The commands, in the order of the list. */
export const COMMANDS = {
  install: {
    arguments: [],
    options: ["--dry-run"],
    summary: "Installs or updates aula in this folder, and links its skills.",
    description:
      "Installs or updates aula in this folder: it adds @beff/aula, @beff/aula-cli and @beff/aula-method at the version of this command, and typescript and @types/node, with the package manager of the lockfile (npm when there is none). It writes a package.json, a .gitignore and a tsconfig.json, each when there is none. It links each skill of node_modules/@beff/aula-method/skills/ into .claude/skills/ and .agents/skills/. Run it as npx -y @beff/aula-cli@latest install. When a step fails, the other steps still run, and the command gives an error for each failed step and exits with 1. With --dry-run, it prints each step that it would do and changes nothing.",
  },
  check: {
    arguments: [
      {
        name: "<chapter>",
        kind: "repeated",
        about: "the number of a chapter (1 is the first, 0 the title card): only the findings of these chapters",
      },
    ],
    options: ["--video", "--json", "--snapshot"],
    summary: "The gate: every check that draws no frames, on each video.",
    description:
      "The gate: every check that draws no frames, on each video in order. Each finding prints one time, with its fix once; a note is a finding with the severity note. A series prints its progress on stderr when stderr is a terminal, and its videos print in repository order at the end. A run that is not clean ends with one next: line. With --video <id>, it checks only that video, loaded from its series, so the theme of the series applies, and chapters are allowed with it; with no --video, a series is checked every video, with no chapters. With --snapshot <file>, it writes one JSON file that says what each checked video and chapter shows and says; an error writes no snapshot.",
  },
  timeline: {
    arguments: [CHAPTER_LINE],
    options: ["--video", "--json"],
    summary: "The video as text, for the agent: each item with its line and second, and the findings of check.",
    description: `The video as text, for the agent: the metaphor and camera mode of each chapter, each paragraph, say, move and embed with its line, second and note, each finding of check under its item, the notes, the pace, and the count line of check. ${ONE_VIDEO}`,
  },
  preview: {
    arguments: [{ name: "<out>", about: "the folder of the pictures" }, CHAPTER_LINE],
    options: ["--video", "--no-guides"],
    summary: "The pictures: PNG stills of each move, motion stills and contact sheets.",
    description: `The pictures: PNG stills of each move, motion stills and contact sheets of each chapter. It prints one line for each chapter folder, the thumbnail, and the count line when a count is not 0 (run timeline to see the findings). ${ONE_VIDEO}`,
  },
  export: {
    arguments: [{ name: "<file.mp4>", about: "the video file to write" }],
    options: ["--video", "--captions", "--resolution", "--fps", "--voice", "--host-url"],
    summary: "The video file to send to a person, never a check: narrated in this run.",
    description:
      "The video file to send to a person: narrated in this run, H.264 at 1280x720 and 60 fps by default (--resolution <720|1080|1440|2160> gives the height in pixels, and the width is the height × 16 / 9; --fps <30|60> gives the frame rate) and AAC-LC at 48 kHz, with the captions as a subtitle track in the MP4 by default (--captions draws them in the picture, writes an SRT file or removes them). It prints the report of check, then one line with the file, its duration and its music. It needs ffmpeg. It is only to give a file to a person, never a check: use check, timeline or preview. A person who cannot open an address of this machine (Claude chat, a cloud session) watches this file. It needs one video: on a series, give --video <id>.",
  },
  narrate: {
    arguments: [
      { name: "<list.json>", about: "the missing speech of a host" },
      { name: "<folder>", about: "the output folder" },
    ],
    options: ["--narrator-url"],
    summary: "Make the missing speech of a site.",
    description:
      "Check each hash and write the speech of one sentence per hash. Give --narrator-url <url> for the host speech service. This command needs no repository.",
  },
  mix: {
    arguments: [
      { name: "<speech>", about: "the folder of the speech that aula narrate wrote" },
      { name: "<out>", about: "the output folder" },
    ],
    options: [],
    summary: "Make the final sound of each chapter of a site, for a host.",
    description:
      "Mix the speech and the music of each chapter, for each voice of theme.narration.prebuiltVoices, and write one sound file per chapter and the times of each video. It makes no speech: a sentence that is not in <speech> is an error. aula build --prebuilt does this step itself.",
  },
  build: {
    arguments: [{ name: "<out>", about: "the folder of the website" }],
    options: ["--json-metadata", "--thumbnails", "--base", "--copy-cdn", "--prebuilt"],
    summary: "A website of the videos, as plain files for any static host.",
    description:
      "A website of the videos: the files that the entry module imports with their packages, and the web app, as plain files in <out> for any static host. To show it on this machine, start a file server (`python3 -m http.server --directory <out>`), and give the person its address. After an edit, build again, and tell the person to load the page again. With --prebuilt, the command speaks each sentence that is not in the asset cache yet, mixes the final sound of each chapter, and the site has these sounds. The title is the title of the entry module. With --json-metadata <file>, it writes the metadata file for a host, with the snapshot. A check error is then not a failed command: the file has the errors, and the exit code is 0. With --thumbnails <folder>, it draws a PNG of each video into <folder>/<id>.png. A thumbnail that cannot be drawn gives result failed in the metadata file.",
  },
  diff: {
    arguments: [
      {
        name: "<base.json>",
        kind: "optional",
        about: "the snapshot before the change (default: no base, so each video is new)",
      },
      { name: "<head.json>", about: "the snapshot after the change" },
    ],
    options: [],
    summary: "What changed between two snapshots: each video and chapter, and the timeline diff.",
    description:
      "Compares two snapshots made by `aula check --snapshot`: the base and the head, or only the head when no base is given (then each video is new). It reads only the snapshots: no repository, no aula.json, no source file and no git. It prints one JSON object with the aula versions, each video's state, head and chapters, and the line diff of the timeline of each changed chapter. Chapters whose items are equal have a null timeline. A new aula version changes every chapter and makes every video whole.",
  },
  tokens: {
    arguments: [CHAPTER_LINE],
    options: ["--video", "--language"],
    summary: "The phonemes of a chapter or of texts: to test a reading, and for training data.",
    description:
      'With <chapter>, it writes one JSON line {"file", "line", "text", "phonemes"} for each say of the chapter, with its pronounce words and the lexicon of the video: on a series, give --video <id>. With no <chapter>, it gives Kokoro v1.0\'s token ids of texts, for training data: it reads JSON lines {"id"?, "text"} on stdin, and writes {"id"?, "batches": [{"phonemes", "ids"}]} on stdout, with the whole text in one batch. With no --video, give --language. With --video, it reads the texts in the language and with the lexicon of the video: the phonemes that the aula voices speak, to test a reading.',
  },
} as const satisfies Readonly<Record<CommandName, Command>>;

const isCommand = (name: string): name is CommandName => Object.hasOwn(COMMANDS, name);
const NAMES: readonly CommandName[] = Object.keys(COMMANDS).filter(isCommand);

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

/** The text of an argument in a usage line: `<out>`, `[<out>]`, `[<chapter> ...]`. */
function argumentText(argument: Argument): string {
  if (argument.kind === "optional") return `[${argument.name}]`;
  if (argument.kind === "repeated") return `[${argument.name} ...]`;
  return argument.name;
}

/** The usage line of `command`: `aula check [<chapter> ...] [--json] …`. */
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
  const { arguments: args, description } = COMMANDS[command];
  const options = [...COMMANDS[command].options, ...repositoryOptions(command)];
  return [
    usageLine(command),
    "",
    ...wrap(description, WIDTH, ""),
    "",
    ...(args.length === 0 ? [] : ["Arguments:", ...columns(args.map((argument) => [argument.name, argument.about]))]),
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
      "Repository commands read the entry module that aula.json names: one video or a series of videos. <chapter> is the number of a chapter in the chapter list of the page: 1 is the first, 0 the title card. Messages name the lines of the chapter modules (file:line:col).",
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
    if (!row.options.includes(arg) && !repositoryOptions(command).includes(arg))
      throw argumentError(command, `aula ${command} takes no ${arg}`);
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
  const absent = (row.required ?? []).find((name) => !args.values.has(name));
  if (absent != null) {
    const option: Option = OPTIONS[absent];
    throw argumentError(command, `aula ${command} needs ${absent}${option.value == null ? "" : ` ${option.value}`}`);
  }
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
