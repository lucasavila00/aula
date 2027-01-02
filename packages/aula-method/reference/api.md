# API

A chapter and a kit import one namespace, `m`, from `@beff/aula`. `m.<ManimName>` is the Manim CE name. The hover docs give each name; `aula check` finds a name that `m` does not have. This page gives the rules and the gotchas.

## Calls

- Snake_case becomes camelCase. Call classes without `new`.
- Positional arguments keep Manim's order. Keyword arguments go in one last object. An omitted argument has Manim's default.
- A point is `[x, y]`. Use `m.add`, `m.sub`, `m.mul` and `m.norm`: arrays have no operators.
- A colour is a `"#RRGGBB"` string. A complex number is `[re, im]`.
- `mob.shift` is bound to `mob`, so `ApplyMethod(mob.shift, m.UP)` and `always(label.nextTo, dot, m.UP)` work as in Manim.
- `===` compares nodes. `mob[i]`, `mob.length` and `for…of` use `mob.split()`, as in Manim.
- There is no `setWidth`: set `mob.width = 3` or use `scaleToFitWidth`.
- An animation plays one time. Make a new animation for each `s.play`.
- Two animations of one play that change the same object: the later wins, and `aula check` warns. Chain the methods on one `.animate`.
- An object that faded out but is still a part of a group comes back when the group moves. Take it out of the group: `group.remove(old).add(new)`.
- `animate({ pathArc })` turns the object on its way when the same move changes its size. `m.MoveAlongPath` does not turn it.
- The objects that the function of `alwaysRedraw` makes live for one step. Do not keep them.
- Shuffles, random colours and graph layouts use a fixed seed: each build is the same.

## Run times

- In a move, run times are Manim lengths: the engine scales them to the timing of the `show` ([How long a move takes](./chapters.md#how-long-a-move-takes)). Outside a move (a card), they are seconds.
- A loop is not a part of a move. The `runTime` of its animation is real seconds ([A loop](./chapters.md#a-loop)).
- `s.play(..., { runTime })` sets the run time of every animation of the play. Without it, the play is as long as its longest animation.
- A `runTime` on a group stretches the whole group. The parts keep their proportions.
- A rate function is any `(t) => number`. An animation calls it with `t` only: for Manim's extra arguments, write `(t) => m.smooth(t, 4)`.

## Files

A file is an import, as in Vite. The default export is an `Asset`. `m.Image`, `embed` and the font files take only an asset.

```ts
import photo from "./pictures/photo.png";
const picture = m.Image(photo, { height: 3 });
```

- The path starts at the folder of the module.
- Extensions: `mp4`, `webm`, `wav`, `mp3`, `png`, `jpg`, `jpeg`, `webp`, `gif`, `svg`, `ttf`, `otf`.
- A kit ships its files and imports them. A video replaces a kit file through an optional asset of the kit ([Files of a kit](./kits.md#files-of-a-kit)).
- `aula build` carries each imported file, and no other file.
- The `sources` of a paragraph are not files: no command loads them.

| Code | When |
| --- | --- |
| `import-missing` | No file at the path of an import, or a path of a file with no `./` at its start. |
| `import-dynamic` | An `import()` ([Each import is a statement](./runtime.md#each-import-is-a-statement)). |
| `import-outside` | The path of an import goes out of the folder of `aula.json`, also through a symbolic link, or is absolute ([Project layout](./cli.md#project-layout)). |
| `import-kind` | An import of a file that aula does not load. |
| `import-form` | An import with the wrong `with`, an import of a name from JSON or from a picture, a clip, a sound or a font, an import of a value from a file of types (`.d.ts`), or `require()` ([What an import finds](./runtime.md#what-an-import-finds)). |
| `module-error` | A module that aula cannot load: a syntax error, a package that is not in `node_modules` or that does not give the file, a package with two folders (two versions), a module of Node, an import of a name that the module does not export, or a CommonJS module. |
| `asset-path` | A value that is not an imported file, for example a string. |
| `asset-kind` | The wrong kind for the call. |
| `asset-missing` | The file is gone since the import. |
| `asset-file` | The file is too large, or aula refuses its content. |
| `font-file` | Not a TTF or OTF font, or too large. |

## Images

`m.Image(file, { height, width })` is an object of the scene: it moves, scales, rotates and fades like a shape. It is 2 units high by default. It has no stroke.

- PNG, JPEG and WebP: the file. GIF: the first frame. SVG: one picture, not a group of shapes, so `m.Create` does not draw its paths.
- Maximum 10 MB and 36 million pixels.
- aula refuses a picture that depends on the viewer: an animated PNG or WebP, a JPEG with an EXIF orientation, a CMYK or 12-bit JPEG, an SVG with script, animation, `<foreignObject>`, text, `<image>` or a link to another file. Turn SVG text into paths.
- A raster picture shown larger than its pixels is soft.
- A picture that shows more pixels on screen (at 1920×1080, with the zoom of the ambient motion) than `picture-too-large` allows is a warning (`picture-too-large`, [Editorial rules](./kits.md#editorial-rules)). Show it smaller.

An icon in a move:

```ts
import person from "./pictures/person.svg";

const ana = m.Image(person, { height: 2 });
s.play(m.FadeIn(ana));
s.play(ana.animate.shift([3, 0]));
```

- The colours are in the SVG file: `setColor` does not change them. An icon in two colours is two files.
- To show an icon, use `m.FadeIn` or `m.GrowFromCenter`.
- The label of an icon is an `m.Text` next to it.

## Formulas

`m.MathTex` and `m.Tex` use MathJax. You do not install TeX.

In `m.Tex`, the text between `$` signs is math. `$$…$$` is display math, on its own line. `\\` in the text starts a line, and the lines are centred. Between `{` and `}`, a new line is an error: close the group first. Write a dollar sign as `\$`.

- TeX packages: `base`, `ams`, `boldsymbol`, `braket`, `cancel`, `cases`, `centernot`, `extpfeil`, `gensymb`, `html`, `mathtools`, `mhchem`, `newcommand`, `physics`, `textmacros`, `upgreek`.
- Each argument and each `{{ … }}` group is a part, and must parse alone.
- `\color` is not available: use `setColorByTex`. For lines, put `\begin{aligned} … \end{aligned}` in one part.
- An isolated substring does not make a part, as in Manim. `getPartByTex` gives the group of its glyphs.
- The text parts (`\text`) are text of the body role.

## Text

- `DecimalNumber`, `Integer` and the numbers of a `NumberLine` are body text, not `MathTex`. The `unit` is plain text.
- `MarkupText` takes only `<b>`, `<i>`, `<span>` and `<gradient>`. A `<span>` has the attributes `foreground`, `weight` and `style`, and a `<gradient>` has `from` and `to`. Each value is between quotes: `<span foreground="#FF0000">`. Another attribute is an error.
- The labels of a `NumberLine` have the decimal places of the step of `xRange`. A number with more places (0.5 with the step 1) is an error: give `decimalNumberConfig: { numDecimalPlaces: 1 }`.
- `Code` highlights with bat: `formatterStyle` is `"dark"` or `"light"`. A `language` with no grammar is an error. It has no `codeFile`.
- A character that no face has (CJK, emoji) is an error, not a box.

## The video

`aula.json` has the title, the music and the list of the chapters of a video ([A video](./cli.md#a-video)). The code of a video is its chapters ([Chapters](./chapters.md)), its thumbnail and its theme.

Each chapter `id` is unique in the video. Two videos can list the same chapter module.

### The thumbnail

```ts
// first-video/thumbnail.ts
import { AulaDrawing, m } from "@beff/aula";

export default AulaDrawing((theme) => m.Circle({ radius: 2, color: theme.picture.accent }));
```

- The module has [a drawing](#a-drawing). It is the picture of the video in the lists of the site, and in the player before the first play, with a large play button over its middle.
- Do not write the title in it.
- `aula check` runs it with the whole video, not with one chapter.

### A drawing

`AulaDrawing((theme) => object)` is one still picture. It is the default export of a module: the thumbnail of a video, or the code on stdin of [`aula draw`](./cli.md#draw).

- The function gives one object of `m`: `m.VGroup(a, b)` for more. aula puts it on `theme.picture.background` in the 16:9 frame and draws one frame.
- `theme` is the theme of the video for a thumbnail, and that of the project for `aula draw`.
- It gets no scene: no `play`, no `wait`, no narration.
- `drawing-invalid` is the error of a module with no default export, of a default export that is not an `AulaDrawing`, and of a function that gives no object of `m`. It names the file and the line.

### The theme of a video

```ts
// first-video/theme.ts
export default { picture: { bodyFont: "Inter" } };
```

The module has only what this video changes. The look of the kit comes from the project ([Themes](./kits.md#themes)).

### Fonts

The font files are in `theme.picture.fonts`: `{ family, file, weight?, style? }`. The files of a kit, a playlist and a video add up. aula reads TTF and OTF only, not WOFF, WOFF2 or TTC.

| Role | Theme fields | Texts | Default |
| --- | --- | --- | --- |
| body | `bodyFont`, `bodyWeight` | Every text with no other role, the numbers, the text parts of `Tex`. | Nunito Sans 400 |
| heading | `headingFont`, `headingWeight` | The cards; `role: "heading"`. | Nunito Sans 700 |
| mono | `monoFont`, `monoWeight` | `m.Code`, `\texttt`, `font: "Monospace"`, `role: "mono"`. | JetBrains Mono 400 |

- A text names a family in `font`. A weight or italic with no face is an error. `slant` is `m.NORMAL`, `m.ITALIC` or `m.OBLIQUE` (a faux italic). The built-in families have no italic face.
- Make each text in the timeline of a chapter: the video fonts exist only while a chapter runs (`text-outside-chapter`).
- Check the licence of a font before you add it.

## Limits

The engine is wasm32. A scene over a limit gets an error at the call, with the fix. A narration over its limit is the error `narration-too-long` of the video.

A number that you give is finite: `NaN` or `Infinity` is the error `bad-argument` at the call. `plot` and `StreamLines` leave out a place where your function has no value, as `1 / x` at 0.

| Limit | Value | Fix |
| --- | --- | --- |
| Nested groups | 500 | One flat group. |
| Nested animations | 100 | One flat `Succession` or `AnimationGroup`. |
| Curves of one object | 100 000 | Fewer points. |
| A count (`numComponents`, `blinks`), or the values that the step of a range gives | 100 000 | A smaller count, or a larger step. |
| Counts that multiply: `rows` × `cols` of `arrangeInGrid`, `xRange` × `yRange` of `ArrowVectorField`, `nRepeats` × `xRange` × `yRange` of `StreamLines` | 100 000 | A smaller count, or a larger step. |
| Steps of `StreamLines`: its lines × `virtualTime / dt` | 5 000 000 | A larger `dt`, or fewer lines. |
| Work of the `spring` layout of `Graph`: vertices × vertices × `iterations` | 50 000 000 | Fewer `iterations`. |
| Shapes in one frame | 20 000 | Many small marks as one path. |
| Recording of one chapter | 1 GB of outlines | Fewer objects or points in the move. Shift, scale and fade store no outline. |
| Scene of one chapter | 1 MB after gzip | [The size of a scene](#the-size-of-a-scene). |
| Narration of one video | 1 hour, estimated from its text. A sentence counts as 1 second or more. | A shorter text, or two videos. |

### The size of a scene

The scene of a chapter is its finished drawing: the shapes, and how they move. A viewer downloads it before the chapter plays. `aula check` measures it after gzip. Picture files do not count: they are files of their own.

| Code | When |
| --- | --- |
| `limit-scene` (error) | The scene of a chapter, of a thumbnail or of `aula draw` has more than 1 MB (1,000,000 bytes). |
| `heavy-object` (warning) | The objects that one line shows take more than 250 KB of the scene. |

Each names the line, and what takes the most bytes. For a thumbnail and `aula draw`, the line is that of `AulaDrawing`:

| Cause | Fix |
| --- | --- |
| Code draws the shape again (`alwaysRedraw`, an updater, an animation in JavaScript), and the scene keeps many shapes of it | For a curve, a larger step in `xRange`. Or a move that the engine can describe: the scene then keeps the start and the end |
| The shapes have very many points | Fewer points |
| Code moves many objects one by one | One animation of their group |

```ts
// The scene keeps the shapes of the curve that its movement needs, each with 120 parts:
s.add(m.alwaysRedraw(() => axes.plot((x) => Math.sin(k.getValue() * x), { xRange: [0, 6, 0.05] })));
s.play(k.animate.setValue(3));

// The scene keeps two shapes:
s.play(m.Transform(curve, curveAt(3)));
```

The function of `alwaysRedraw` and an updater run 240 times each second. The scene keeps only the shapes that a straight line between two others does not give within 0.1 pixels. A shape that follows an object, such as an arrow or a brace, takes few shapes. A curve that bends takes more.

## Differences from Manim CE

- Points have two dimensions. aula draws in 2D: there is no z or 3D. The camera is `s.camera` ([The camera](./chapters.md#the-camera)).
- The camera has a light and a focus: `s.camera.autoLight(parts)`, `s.camera.autoFocus(parts)`, `s.camera.light` and `s.camera.focus`. They are not in Manim ([The light](./chapters.md#the-light), [The focus](./chapters.md#the-focus)).
- A mobject has one fill colour and one stroke colour. There are no background strokes and no sheen. `Group` is a `VGroup`.
- `s.fadeAll({ keep })` fades every object in world space except `keep`. An object in screen space stays. Its Manim length is 1 in a move, and 0.5 s outside.
- A subclass of `m.Animation` runs in JavaScript (make it with `new`). The engine runs the built-in animations and does not call their hooks.
- `VDict` and `Graph` use `get(key)` for `[key]`. `printFamily` returns the text.
- `Graph` layouts are computed by aula, not networkx: the positions differ from Manim. `"planar"` is an error.
- A name in the options of a `Graph` that is not one of its vertices or edges is an error, and so is a vertex with no position in `layout`. In `edgeConfig`, `"a,b"` and `"b,a"` are the same edge of a `Graph`, and two edges of a `DiGraph`.
- A wrong word for an option with a fixed list of words is an error: `slant: "italics"`.
- `plot` takes no `discontinuities`: use `m.ParametricFunction`.
- An updater gets the object and no `dt`: `addUpdater((object) => …)`. So there is no `alwaysShift`, `alwaysRotate`, `turnAnimationIntoUpdater`, `cycleAnimation`, `AnimatedBoundary`, `TracedPath(dissipatingTime)`, `StreamLines.startAnimation`, nudge updater of a `VectorField`, `ChangeSpeed.addUpdater` or `s.addUpdater`.
- For Manim's `cycle_animation`, and for each motion that an updater with `dt` made, use `m.Loop(animation)`. It is not in Manim ([Motion that repeats or follows](./chapters.md#motion-that-repeats-or-follows)).
- `getUpdaters` gives only what `addUpdater` added. A copy has no updaters.
- The parameter `function` is `func`, and `var` is the value: JavaScript reserves the words.
- `left()`, `right()`, `top()`, `bottom()` and `bounds()` give the edges as numbers. They are not in Manim.
- The TeX string of a `BulletedList` item has no trailing `\\`, so `getPartByTex("Item 1")` finds it.

