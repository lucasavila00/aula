# Kits

A kit is a userspace package of components, a palette and a theme part. aula ships no kit. `examples/example-kit` of the aula repository is the reference.

- A kit imports `m` from `@beff/aula`, as a chapter does.
- It exports one namespace object (`export * as kit from "./kit.ts"`) and its `theme` part.
- Kit files import other kit files with a relative path. They need no compile step.

## Components

- A component is an exported function that returns a Mobject.
- Its optional arguments are one last options object. Export the options interface, write one defaults object, and merge: `{ ...DEFAULTS, ...given }`.
- Names follow Manim: camelCase. A component that works as a Manim class starts with a capital letter (`BalanceSheet`).
- A component with methods is its group with the methods added: `Object.assign(group, methods)`. Export the type of the methods.
- A component with ambient motion gives the `ValueTracker`s that its updater reads. It gives no method that changes the object. Refer to [Updaters in a move](./chapters.md#updaters-in-a-move).
- A layout can scale or move a component. A component that keeps geometry numbers reads them again from its drawing (`follower` in `example-kit`).

## Where a component goes

A picture of one video stays in its folder. When a second video needs it, move it to the kit. Do not copy it.

## Domain checks

- `throw new Error(message)` stops the chapter. Name the function, the wrong value and the rule in the message. Do not check what TypeScript checks.
- `s.warn(code, message, at?)` in a component reports a warning that only its code knows.

### Editorial rules

The core has no style rule. The rules are in `theme.rules`: a record from the rule id to its rule or its setting. The types `Rule`, `Hooks` and the facts (`Stage`, `ParagraphFacts`, `ChapterFacts`, `TimedMove`, `TimedChapter`, `VideoFacts`, `RepositoryFacts`) document each hook. `ThemePart["rules"]` types the ids and options of the rules that the program ships.

- `method` of `@beff/aula-method` is a theme part that gives the rules of the method. The repository gives it in its theme module.
- A theme part that gives `rules` adds its rules and settings to the parts before it. So a video adds a rule with `theme: { rules: { mine } }` and turns a rule off with `theme: { rules: { "slow-move": "off" } }`.
- A rule keeps its state between hooks in the closure of `create`.
- A rule reports with `report`. It never throws: a throw is the error `rule-threw`.
- The rule id, the key of `rules`, is the code of its findings.

| Value for an id              | Meaning                                                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------- |
| A `Rule`                     | Defines the rule, with its options and its default severity. A later rule replaces the rule and its settings. |
| `"off"`, `"warn"`, `"error"` | Sets the severity of the rule that a part before it defines.                                                  |
| `[severity, options]`        | Sets the severity and lays its options over the options before them and the defaults of the rule.             |

The rules run in the order in which their ids first appear. An unknown rule id (with the nearest id), a wrong severity, an option that the rule does not have, or an option of the wrong type is an error.

To change a rule of the method, merge a part over `method` in the repository theme:

```ts
// theme.ts
import { m } from "@beff/aula";
import { method } from "@beff/aula-method";

export default m.mergeTheme(method, {
  rules: {
    "slow-move": ["warn", { factor: 4 }],
    "layout-overlap": "error",
    "music-same-bed": "off",
  },
  music: { track: "major-125" },
});
```

The rules of the method, their default severity, their options and their values for each language where they differ from the default:

<!-- rules:start -->

| Rule                    | Default severity | Options                                                                                                                                             | en / pt-BR / es-419                                                 | What it finds                                                                                             |
| ----------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `shared-object-play`    | `warn`           | —                                                                                                                                                   | —                                                                   | Two animations of one play change the same object.                                                        |
| `layout-brief`          | `warn`           | `seenOpacity = 0.2`                                                                                                                                 | —                                                                   | A text leaves in the move that shows it.                                                                  |
| `layout-tiny`           | `warn`           | `minFontSize = 28`, `seenOpacity = 0.2`                                                                                                             | —                                                                   | A text is smaller than the minimum font size.                                                             |
| `layout-glyph`          | `error`          | `seenOpacity = 0.2`                                                                                                                                 | —                                                                   | A character that no font of the video has.                                                                |
| `layout-frame`          | `warn`           | `seenOpacity = 0.2`                                                                                                                                 | —                                                                   | Content is outside the safe area, or chrome is outside the frame.                                         |
| `notice-overlap`        | `warn`           | `seenOpacity = 0.2`                                                                                                                                 | —                                                                   | Content is in the reserved notice band or nearer to it than the camera margin.                            |
| `caption-overlap`       | `warn`           | `seenOpacity = 0.2`                                                                                                                                 | —                                                                   | A text is in the bottom quarter of the frame, under the captions and the controls of a player.            |
| `picture-too-large`     | `warn`           | `maxSide = 8192`                                                                                                                                    | —                                                                   | A picture shows more pixels for a side in the 720p export than the limit.                                 |
| `layout-arrow`          | `warn`           | `margin = 0.02`, `seenOpacity = 0.2`                                                                                                                | —                                                                   | An arrow shaft crosses a text.                                                                            |
| `layout-overlap`        | `warn`           | `gap = 0.06`, `seenOpacity = 0.2`                                                                                                                   | —                                                                   | Two texts are nearer than the gap.                                                                        |
| `layout-shape`          | `warn`           | `seenOpacity = 0.2`                                                                                                                                 | —                                                                   | A text crosses the edge of a shape.                                                                       |
| `layout-contrast`       | `warn`           | `minContrast = 4.5`, `seenOpacity = 0.2`                                                                                                            | —                                                                   | A text has a contrast below the minimum on its backdrop.                                                  |
| `embed-no-sentence`     | `warn`           | —                                                                                                                                                   | —                                                                   | An embed is under a say that does not end a sentence.                                                     |
| `paragraph-no-move`     | `warn`           | —                                                                                                                                                   | —                                                                   | A paragraph has no move and no embed.                                                                     |
| `held-picture-says`     | `warn`           | `maxBareSays = 1`                                                                                                                                   | —                                                                   | More than the maximum spoken lines in a row have no new picture.                                          |
| `method-no-mechanism`   | `warn`           | —                                                                                                                                                   | —                                                                   | A paragraph of the method has an empty mechanism.                                                         |
| `method-missing-source` | `warn`           | —                                                                                                                                                   | —                                                                   | A source of a paragraph of the method is a path that is not a file.                                       |
| `no-metaphor`           | `warn`           | —                                                                                                                                                   | —                                                                   | A chapter names no recurring picture.                                                                     |
| `sparse-pictures`       | `warn`           | `maxSaysPerPicture = 2`                                                                                                                             | —                                                                   | A chapter has more spoken lines per picture change than the maximum.                                      |
| `slow-move`             | `warn`           | `factor = 3`                                                                                                                                        | —                                                                   | A move that runs its factor times its length in Manim or more.                                            |
| `narration-waits`       | `warn`           | `seconds = 1`                                                                                                                                       | —                                                                   | The narration waits the given seconds or more for a move.                                                 |
| `long-paragraph`        | `warn`           | `maxWords = 45`                                                                                                                                     | `pt-BR`: `maxWords = 40`; `es-419`: `maxWords = 40`                 | A paragraph that the narrator counted speaks more than the maximum words with no pause.                   |
| `held-picture-speech`   | `warn`           | `seconds = 14`                                                                                                                                      | —                                                                   | One picture holds over two or more spoken lines for more than the given seconds of speech.                |
| `fast-chapter`          | `warn`           | `maxWordsAMinute = 185`                                                                                                                             | `pt-BR`: `maxWordsAMinute = 165`; `es-419`: `maxWordsAMinute = 165` | A chapter speaks more words a minute than the maximum over its length on the narrator's clock.            |
| `music-same-seed`       | `warn`           | —                                                                                                                                                   | —                                                                   | Two videos of the series have the same music seed.                                                        |
| `music-same-bed`        | `warn`           | —                                                                                                                                                   | —                                                                   | Two videos of the series with different seeds get the same music bed.                                     |
| `file-names`            | `warn`           | `names = {"**/":"kebab-case","**":"kebab-case","**/*.{ttf,otf}":"any","**/{README,CHANGELOG,LICENSE,NOTICE,AGENTS,CLAUDE,SKILL,GUIDE,OFL}*":"any"}` | —                                                                   | The name of a file or a folder does not have the style of its pattern.                                    |
| `repository-layout`     | `warn`           | —                                                                                                                                                   | —                                                                   | A module of a series or a library is not in the folder of its video or in `shared/`.                      |
| `repository-import`     | `warn`           | —                                                                                                                                                   | —                                                                   | A module of a video imports another video, or `shared/` or the theme imports a module that is not shared. |

<!-- rules:end -->

### Rules of the repository

Three rules of the method read the repository, and not one video:

- `file-names` checks the name of each file and folder.
- `repository-layout` checks the place of each module. Refer to [Repository layout](cli.md#repository-layout).
- `repository-import` checks what each module imports.

`aula check` runs them one time for the repository. It does not run them when you give chapter numbers. When the videos have different themes, the rule comes from the first video whose theme has it.

A kit sets the rules in its theme. Each repository that uses this theme gets them:

```ts
export default m.mergeTheme(method, {
  rules: {
    "file-names": [
      "error",
      {
        names: {
          "**/": "kebab-case",
          "**": "kebab-case",
          "**/*.{png,svg}": "snake_case",
          "**/README.md": "any",
        },
      },
    ],
    "repository-layout": "error",
    "repository-import": "off",
  },
});
```

The options of `file-names`:

```ts
type NameStyle =
  | "kebab-case" // interest-rate
  | "camelCase" // interestRate
  | "PascalCase" // InterestRate
  | "snake_case" // interest_rate
  | "any"; // No check.

type FileNamesOptions = {
  // The key is a glob pattern for the path from the folder of aula.json.
  // A pattern that ends with "/" is for folders. Each other pattern is for files.
  // The last pattern that matches a path gives its style.
  // A path that matches no pattern has no check.
  names: Record<string, NameStyle>;
};
```

- The `names` that you give replace all the default `names`.
- In a pattern, `*` is any text in one name, `**` is any number of folders, `?` is one character, `[a-z]` is one character of a set, and `{a,b}` is one of its parts.
- The style applies to the name of a file before its first dot: `interest-rate` in `interest-rate.test.ts`.
- A letter can have an accent, and a name can have digits.
- By default, a font file (`.ttf`, `.otf`) and a document with a usual name in capital letters (for example `README.md` or `LICENSE`) can have any name.
- The rule does not read `node_modules`, a name that starts with a dot, or a folder that has its own `aula.json`.

To write another rule of the repository, use the hook `repository`. Its argument has the type `RepositoryFacts`, and `matchesGlob(pattern, path)` compares a path with a pattern:

```ts
import { matchesGlob, type NoOptions, type Rule } from "@beff/aula";

export const noJpeg: Rule<NoOptions> = {
  summary: "A picture is a JPEG file.",
  options: {},
  create: () => ({
    repository({ files }, report) {
      for (const { path, place } of files) {
        if (!matchesGlob("**/*.{jpg,jpeg}", path)) continue;
        report({ message: `${path} is a JPEG file`, hint: "save it as a PNG file", at: place });
      }
    },
  }),
};
```

| Field of `RepositoryFacts` | Meaning                                                                                                                                                                                              |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `singleVideo`              | True when the entry is one video, and not a series or a library.                                                                                                                                     |
| `entry`, `theme`           | The path of the entry module and of the theme module. `theme` is absent when the theme is a package.                                                                                                 |
| `files`                    | Each file and folder: `{ path, kind, place }`. `kind` is `"file"` or `"folder"`.                                                                                                                     |
| `modules`                  | Each module that the entry, the theme or a video loads: `{ path, place }`. A picture or a font that a module imports is here too. `place` is the first `import` statement of the module.             |
| `videos`                   | Each video: `{ id, module, chapters }`. `module` and each chapter are `{ path, place }`, with the place of the `AulaVideo` or `AulaChapter` call. A video that the check skips has no chapters here. |
| `imports`                  | Each `import` statement between two modules of the repository: `{ from, to, place }`. An `import()` is not here.                                                                                     |

Each path starts at the folder of `aula.json`. A module of a package is in none of these fields.

### Check the sources

A chapter of the method writes ``paragraph`mechanism`({ sources })`` in place of `paragraph()`. A source with no space and no `://`, and with a `/` or a `.`, is a path from the repository. `aula check` warns when the path is not a file (`method-missing-source`). The web app does not check paths.

## Themes

The theme is the house style. The type `m.Theme` documents each field. `m.theme` has the defaults.

The theme of a video is these parts, in order. For each field, the nearest part wins:

1. `m.theme`.
2. The theme module of the repository's `aula.json`.
3. The `theme` of each series, from the repository down.
4. The `theme` of the video.

Three fields add up: `picture.fonts`, `narration.lexicon` and `rules`. For one font face or word, the nearest part wins; for one rule id, the parts are applied in order ([Editorial rules](#editorial-rules)).

- Lay parts over each other with `m.mergeTheme(...parts)`.
- An unknown field or a wrong value is an error at the call.
- Give one meaning to each colour in all videos. Write the meanings in the doc comment of the palette.

### The theme of the repository and the two contracts

The repository theme is the default export of the theme module that `aula.json` names:

```json
{ "entry": "./video.ts", "theme": "./theme.ts", "language": "en" }
```

```ts
// theme.ts
import { m } from "@beff/aula";
import { method } from "@beff/aula-method";

export default m.mergeTheme(method, { music: { track: "major-125" } });
```

- `theme` can be a package specifier, such as `"my-kit/theme"`. The kit exports a theme part as the default export of that subpath. A specifier that does not resolve is `bad-entry`.
- `m.theme` has the look, and is fixed: a release does not change its style. `export default {}` uses only the core.
- `method` has the rules, and can change them in a release.

## The notice

A notice is a short text on every frame that says who can see the video: `theme.picture.notice`. It merges as the other fields. `false` in a video removes the notice of its series.

- The text is in a band at the bottom of the frame. Every video reserves the band, with or without a notice. The [safe area](./chapters.md#safe-area) ends above the band.
- `toEdge` and `toCorner` take the top of the band as the bottom edge.
- `notice-overlap` warns at content in the band.
- A non-commercial voice puts its notice before the notice of the video (`run-notice` of the engine). `false` removes only the notice of the video. The notice of the video is its theme field; no option replaces or removes the notice of the voice.

## Lexicon

A kit gives the words of its domain in `narration.lexicon` of its part. Refer to [Pronunciation](./narration.md#pronunciation).

## Files of a kit

- A kit [imports](./api.md#files) its files (a logo, a font). The path starts at the folder of the kit file.
- To let a video replace a file, take an optional asset: `makeCard({ logo })`.
- A kit on npm lists its asset folders in `files` of its `package.json`.

## Replace the card

`m.card` draws the title card, the chapter cards and the docked heading. Give another card in `theme.picture.card`. The type `m.Card` and its `Heading` document the arguments.

- Call `heading.chrome(...mobjects)` before the first play that shows them. The camera does not move chrome, and `s.fadeAll` leaves it.
- The card must end before the first word of the first paragraph. A later end makes the narration wait.
- `m.chapterCard` and `m.dockedHeading` are the two pictures of the default card.

## Checks

- `tsc` checks the types of the kit and of the videos.
- `aula check` finds the errors of a video. To test a rule of the kit, run `aula check --json --repository <fixture>` on a small fixture video. It exits with 1 on an error, and the JSON is still on stdout. Read `code`, never `message`.
- Look at the pictures of a component in the stills of `aula preview`.
- Make Mobjects in a function, not at the top level of a module: outside a run, `m.*` is an error.
