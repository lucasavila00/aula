# Known issues

Limits that we know about and decided to keep for now. Do not report them again. If one starts to cause a real problem, open a new issue that links to the closed issue and says what changed.

| Limit | Why we keep it | Issue |
| --- | --- | --- |
| The aula-voice narrator runs on one WebAssembly thread (aula-tts has one thread). Each page is now cross-origin isolated when the browser allows it ([Cross-origin isolation](web.md#cross-origin-isolation), #933), so `SharedArrayBuffer` is there, but aula-tts does not use threads. | One thread is about 30× real time, and playback needs 1×. | #366 |
| Chapter code may use `Math.random()`, `Date` or state outside `rows`. aula does not check or prevent it, so such a chapter can draw differently in `check`, `preview`, `export` and the web app, which each run the chapter again. | aula does not guard against every misuse for now, and it does not touch JS globals. A mobject's `shuffle()` gives the same order in every run. | #414 |
| jco's glue calls `WebAssembly.promising` for each export while the engine loads. Without JSPI (Node 24, Firefox, Safari), each call throws, and the load is slow. `packages/aula-core/src/load.ts` works around it. | The fix is upstream. When a jco release has it, update jco and remove the workaround. | bytecodealliance/jco#2630 (PR bytecodealliance/jco#2631) |
| Each pool worker holds its own copy of the decoded G2P data and voice weights. The engine cannot read them from a `SharedArrayBuffer`. | The component model does not permit a shared memory, and Rust cannot read from a second memory. The pool limits the number of workers by free memory. Reopen when the shared-everything-threads proposal is in wit-component and jco. | #948 |
| The mobjects have `left()`, `right()`, `top()`, `bottom()` and `bounds()`, which are not in Manim. They give the same numbers as `getLeft()[0]`, `getTop()[1]`, `getCorner(m.DL)` and the other Manim getters, so there are two ways to read an edge. | The rest of the API is only Manim's (#1133). These five stay: the Manim form is longer, and the videos, examples and kits use them in about 33 files. | #1129 |

## Differences from Manim CE

The API of `m`, the mobjects, the animations and `s` is Manim CE's API, and only Manim's (#1133). The pinned commit is in [`manim-ce.json`](../../packages/aula-core/manim-ce.json). Where aula still does something different, the difference is in this table. [Differences from Manim CE](api.md#differences-from-manim-ce) has the details. The names that are not in Manim are in [their own table](api.md#names-that-are-not-in-manim), and the names that aula does not have are in [Out of scope](api.md#out-of-scope).

| Limit | Why we keep it | Issue |
| --- | --- | --- |
| Each isolated substring of `MathTex` (`substringsToIsolate`, the keys of `texToColorMap`) is a top-level part. `m.MathTex("x + y = z", { substringsToIsolate: ["x", "z"] })` has 3 parts. Manim keeps one part for each tex string (here 1), with the substrings as groups inside it. | Not decided yet. | #1161 |
| The tex string of a `BulletedList` item is the item text, so `fadeAllBut("Item 1")` finds the item. Manim adds `\\` to each item, so the same call finds nothing in Manim. | Not decided yet. | #1161 |
| `TransformMatchingShapes` and `TransformMatchingTex` match parts one to one, and the parts with no match fade in place. Manim morphs all the parts of one key as a group, and the parts with no match move toward the other group while they fade. | Not fixed yet. | #1168 |
| `m.Rectangle` takes `color` only as an option. In Manim, `color` is also the first positional argument. | Not fixed yet. | #1169 |
| `Unwrite(mob, { reverse: false })` removes the mobject at the end. In Manim, it stays on the scene with no points. | Not fixed yet. | #1169 |
| `DrawBorderThenFill` without `strokeWidth` draws each outline in the stroke width of its part. In Manim, the outline is 2 wide. | Not fixed yet. | #1169 |
| `mob[i]`, `mob.length` and iteration use only the submobjects. In Manim, a mobject with points of its own is item 0 of itself, so `arrow[0]` is the arrow in Manim and the tip in aula. | Not fixed yet. | #1169 |
| `Vector.coordinateLabel` gives a `MathTex` matrix. Manim gives a `Matrix`. | Not fixed yet. | #1169 |
| `BraceLabel.shiftBrace` puts the new brace in the group in place of the old one. In Manim, the old brace stays in the group, and the new brace is not in it. | Manim's group then does not draw the new brace. | |
| In a move, `runTime` and `s.wait(seconds)` are relative lengths: the parts split the length of the move in proportion ([How long a move takes](chapters.md#how-long-a-move-takes)). In Manim, they are seconds. | The narration gives the length of each move. | #398 |
| Points have two numbers. A complex number is `[re, im]`, a colour is a `"#RRGGBB"` string, and `m.Group` is a `VGroup`. `applyMatrix` and `rotationAboutZ` use 2 × 2 matrices. | aula draws in 2D, and every mobject is vectors. JavaScript has no complex numbers. | |
| JavaScript forms: the keyword arguments are one last object, `function` is `func`, `printFamily` returns the text, `vdict[key]` is `get(key)`, and `ApplyMethod` gives all its arguments to the method. | JavaScript has no keyword arguments, and it reserves the word `function`. | |
| A mobject has one fill colour and one stroke colour. There are no background strokes and no sheen gradients. With `colorscale`, each curve between two samples of a graph has one colour. Each stream line has one colour. Manim's Cairo renderer draws gradients. | The renderer fills each path with one colour. | |
| Random values (random colours, `shuffle`, the noise of stream lines) come from a seeded generator, not from Python's `random` or NumPy. They differ from Manim's, and are the same in each build. | Each build of a video gives the same picture. | |
| `ImplicitFunction` and `plotImplicitCurve` look for the curve on a uniform grid. Manim makes the grid finer near the curve. `Graph` computes its layouts with no networkx, so the positions differ, and `"planar"` is an error. `plot` takes no `discontinuities`. | aula has no NumPy, SciPy or networkx. | |
| `Text`, `MarkupText` and `Code` use the house fonts (Nunito Sans, JetBrains Mono) or the video's fonts, not the system fonts. `slant: "ITALIC"` slants the glyphs of the house font. `MarkupText` takes only `<b>`, `<i>`, `<span>` and `<gradient>`. `Code` has no `code_file`, and `formatterStyle` has two of bat's themes, not the Pygments styles. | The export, the preview and the web app draw the same glyphs on every computer. | |
| `MathTex` and `Tex` use MathJax, not LaTeX: no `tex_template`, no `tex_environment`, no `\color`, and only the packages that [Formulas](api.md#formulas) lists. `DecimalNumber`, `Integer` and the numbers of `NumberLine` are text, not `MathTex`. | You do not install TeX. | |
| An animation plays one time. `wait({ frozenFrame })` has no effect. `getUpdaters` gives only the updaters that `addUpdater` added, and a copy has no updaters. Points that are not a whole curve (after `startNewPath`) are not drawn. | No video needs Manim's behaviour yet. If one does, open an issue. | |
