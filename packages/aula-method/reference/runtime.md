# The runtime of a video

The code of a video is TypeScript. It does not run in a browser or in Node. aula runs it in its own small JavaScript runtime, while a command such as `aula check` or `aula build` works. This page gives what the code can use, and why.

## Why it is small

- **Each build gives the same video.** The code gets no page, no server and no setting of the computer, which could change the result.
- **The code can come from another person.** It has no function that reads a file of the computer or sends a request.
- **The browser runs none of this code.** The build draws each chapter, and the player shows the saved result. So the code has no page that it can change.

## What is there

A video has the names of the JavaScript language, version ES2024, and `console`.

| Part | Names |
| --- | --- |
| Values | `Object`, `Array`, `Map`, `Set`, `String`, `Number`, `RegExp`, `JSON`, `Error` and the others |
| Mathematics | `Math`, `BigInt`, `Float64Array` and the other typed arrays |
| Texts for people | `Intl`, with the data of each language |
| Asynchronous code | `Promise`, also with `await` at the top of a module. The function `timeline` is not asynchronous. |
| Messages | `console` |

The time zone is UTC and the default language is `en-US`, on each computer. For another language, give its name:

```ts
const price = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(1200);
```

## What an import finds

The code uses standard ES modules: `import` and `export`.

| Import | Example |
| --- | --- |
| A module of the project | `import { road } from "../shared/road.ts";` |
| Data | `import rates from "./rates.json" with { type: "json" };` |
| A picture, a clip, a sound or a font ([Files](./api.md#files)) | `import photo from "./photo.png";` |
| A package in `node_modules` | `import { theme } from "our-kit";` |

An import cannot leave the folder of `aula.json` ([Project layout](./cli.md#project-layout)).

### Each import is a statement

aula knows all the files of a video from the text of its code, before any code runs. So `import()` is the error `import-dynamic`, in a project and in a package. Write an `import` statement:

```ts
import { road } from "./road.ts";
import { river } from "./river.ts";

const parts = { road, river };
```

An `import("./road.ts").Road` in a type is correct: it loads nothing.

### Data, pictures and clips

- JSON needs `with { type: "json" }`, and has one value: write `rates.eur`, and not `import { eur }`. The types come from the file.
- An import of a picture, a clip, a sound, a font or a module takes no `with`.
- `import type` of JSON takes no `with`.
- The rule is the same in a package.

### Packages

A package shares code for aula between projects, for example a kit. Its files have the same rules as those of the project: only ES modules, and nothing from a browser or from Node. When a package is not made for aula, write the code that you need in the project.

aula finds the files with [oxc_resolver](https://github.com/oxc-project/oxc-resolver), by the [rules of Node](https://nodejs.org/api/esm.html#resolution-algorithm-specification) for ES modules. The check of the types uses the same files, or the types that the package names for them. A package that is a link to a folder of the project gives the files of that folder: `import "our-kit"` and `import "./our-kit/index.ts"` load one module.

| Option of `oxc_resolver` | Value |
| --- | --- |
| The conditions of `exports` and `imports` | `import` and `default`, in the order of the package |
| The field of a package with no `exports` | `main` |
| The extensions that an import can leave out | None |

| Import | aula |
| --- | --- |
| A name in `exports`, also with a wildcard (`"./icons/*"`) | Loads it |
| A private name of a package (`#name`, in the field `imports`) | Loads it |
| A package with no `exports` and no `main` | An error |
| A file that `exports` does not list | An error |
| `./shapes` for `./shapes.js`, in a package | An error |
| CommonJS (`require`), a module of Node (`node:fs`), CSS | An error. With `import type`, a [type error](./cli.md#the-types) |

## `console`

Use `console` to look at a value while you write a chapter. `console.log` and `console.info` write to stdout. `console.warn` and `console.error` write to stderr.

- An object prints as JSON. A `Map` or a `Set` prints as `{}`: write `console.log([...map])`.
- A line can print more than one time, because aula calls `timeline` more than one time.
- With `--json`, use `console.error`. The text of `console.log` is on stdout, together with the JSON.

## What is not there

| Not there | Use in its place |
| --- | --- |
| `document`, `window`, `HTMLElement` | The objects of `m`. aula makes the page. |
| `OffscreenCanvas`, `Image` | The shapes of `m`, or `m.Image` with an imported picture |
| `fetch`, `XMLHttpRequest`, `WebSocket` | Save the data in a file of the project, and import it |
| `process`, `Buffer`, `__dirname`, and modules such as `node:fs` | An import, for a file. There is nothing for the others. |
| Timers, for example `setInterval` and `requestAnimationFrame` | `s.wait`, the timing of a `show`, or [`m.Loop`](./chapters.md#a-loop) |
| `performance` | The narration is the clock ([Timing on spoken words](./chapters.md#timing-on-spoken-words)) |
| `crypto`, `WebAssembly` | Nothing. Write the code in TypeScript. |

Each of these names is a [type error](./cli.md#the-types), and also what is newer than ES2024. The code stops when it uses the name:

```text
double-the-side.ts
  12:5 error[TS2304]: Cannot find name 'fetch'.
  12:5 error[reference-error]: fetch is not defined
```

For some names, the message continues: it tells you to change the `tsconfig.json` or to install types. Do not do that: aula does not read that file, and the name is still not there when the code runs. A JavaScript file has no check of the types, so it gives only `fetch is not defined`.

The check of the types does not find these, and the error comes when the code runs: `eval`, `new Function`, `SharedArrayBuffer` and `Atomics`.

### No clock and no random numbers

Each build must give the same video. So these calls are the error `thrown`, at the line of the call:

| Call | Use in its place |
| --- | --- |
| `Date.now()`, `new Date()` and `Date()`: the time of now | A date that you write: `new Date("2026-01-31")` |
| `format()` and `formatToParts()` of an `Intl.DateTimeFormat`, with no date | The same function with a date: `format(new Date("2026-01-31"))` |
| `Math.random()` | Numbers that you write or compute. For colours, `m.randomColor()` or `m.RandomColorGenerator(7).next()`. For the order of a group, `group.shuffle()`. These give the same result in each build. |

```text
double-the-side.ts
  12:21 error[thrown]: a video has no clock: each build must give the same video. Write the date: new Date("2026-01-31")
```

The rest of `Date` works.

## No shared state

**The code of a video depends only on its imports.** It changes no global, and no value of a module that another chapter reads. A chapter can then run alone, before or after each other one.

aula does not check this. A build of code that breaks this rule can show an old result.

## The limits

| Limit | Value |
| --- | --- |
| The time of the code of one chapter | 60 s |
| The memory of the JavaScript objects | 4 GB on a computer with 16 GB of memory or more. It is less on a smaller one. |
| The text of `console` in one command | 16 MB |

Code that goes over a limit ends the command with an error. The cause is usually a loop with no end. `--isolation sandbox` has more limits, for a project that you do not trust ([The level `sandbox`](./cli.md#the-level-sandbox)).
