// The globals that a video can use next to those of the language: `console`, for a look at a value while you
// write a chapter. aula runs a video with no Node and with no page, so their other globals are type errors.
// The build of the package (scripts/build.ts) adds this file to the types: the sources of aula have the types of Node.

interface Console {
  log(...data: unknown[]): void;
  info(...data: unknown[]): void;
  warn(...data: unknown[]): void;
  error(...data: unknown[]): void;
}

// oxlint-disable-next-line no-var -- the global of a host
declare var console: Console;
