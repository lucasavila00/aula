# API

A chapter and a kit import one namespace, `m`, from `@beff/aula`. `m.<ManimName>` is the Manim CE name. The hover docs give each name; `tsc` and `oxlint` find a name that `m` does not have. This page gives the rules and the gotchas.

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
- The objects that the function of `alwaysRedraw` makes live for one frame. Do not keep them.
- Shuffles, random colours and graph layouts use a fixed seed: each build is the same.

## Run times

- In a move, run times are Manim lengths: the engine scales them to the timing of the `show` ([How long a move takes](./chapters.md#how-long-a-move-takes)). Outside a move (a card), they are seconds.
- An updater with `dt` runs on the real clock in a move, unless it has `{ clock: "move" }` ([Updaters in a move](./chapters.md#updaters-in-a-move)).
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
- `aula site` carries each imported file, and no other file.
- The `sources` of a paragraph are not files: no command loads them.

| Code | When |
| --- | --- |
| `import-missing` | No file at the path of an import. |
| `import-kind` | An import of a file that aula does not load. |
| `asset-path` | A value that is not an imported file, for example a string. |
| `asset-kind` | The wrong kind for the call. |
| `asset-missing` | The file is gone since the import. |
| `asset-file` | The file is too large, or aula refuses its content. |
| `font-file` | Not a TTF or OTF font, or too large. |

## Images

`m.Image(file, { height, width })` is an object of the scene: it moves, scales, rotates and fades like a shape. It is 2 units high by default. It has no stroke.

- PNG, JPEG and WebP: the file. GIF: the first frame. SVG: one picture, not a group of shapes, so `m.Create` does not draw its paths.
- Maximum 10 MB and 36 million pixels.
- aula refuses a picture that depends on the viewer: an animated WebP, a JPEG with an EXIF orientation, a CMYK or 12-bit JPEG, an SVG with script, animation, `<foreignObject>`, text, `<image>` or a link to another file. Turn SVG text into paths.
- A raster picture shown larger than its pixels is soft.
- A picture over 8192 pixels on screen (at 1280×720, with the camera zoom) is a warning (`picture-too-large`). Show it smaller.

## Formulas

`m.MathTex` and `m.Tex` use MathJax. You do not install TeX.

- TeX packages: `base`, `ams`, `boldsymbol`, `braket`, `cancel`, `cases`, `centernot`, `extpfeil`, `gensymb`, `html`, `mathtools`, `mhchem`, `newcommand`, `physics`, `textmacros`, `upgreek`.
- Each argument and each `{{ … }}` group is a part, and must parse alone.
- `\color` is not available: use `setColorByTex`. For lines, put `\begin{aligned} … \end{aligned}` in one part.
- An isolated substring does not make a part, as in Manim. `getPartByTex` gives the group of its glyphs.
- The text parts (`\text`) are text of the body role.

## Text

- `DecimalNumber`, `Integer` and the numbers of a `NumberLine` are body text, not `MathTex`. The `unit` is plain text.
- `MarkupText` takes only `<b>`, `<i>`, `<span>` and `<gradient>`.
- `Code` highlights with bat: `formatterStyle` is `"dark"` or `"light"`. A `language` with no grammar is an error. It has no `codeFile`.
- A character that no face has (CJK, emoji) is an error, not a box.

## The video: `AulaVideo`

```ts
export default AulaVideo({
  id: "inside-the-rust-engine",
  title: say`Inside the Rust Engine`,
  music: { seed: "inside-the-rust-engine" },
  theme: m.mergeTheme(theme, { picture: { bodyFont: "Inter" } }),
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./a-tree-of-shared-nodes.ts"), () => import("./whole-frames.ts")],
});
```

```ts
// thumbnail.ts
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) => m.Circle({ radius: 2, color: theme.picture.accent }));
```

- `id` is the URL of the video. aula never makes or changes it, and has no redirect.
- `music` is required: `{ seed }` or `false`.
- `chapters` lists the chapter modules in order, each as `() => import("./chapter.ts")` ([ADR 16](../adr/16-lazy-entries.md)). Do not import a chapter module with an `import` statement: the page then loads it to list the videos (`chapter-static-import`).
- `thumbnail` is required: `() => import("./thumbnail.ts")`, the picture of the video in the lists of the site. The module exports `AulaThumbnail((theme) => m.Mobject)` as its default. It imports only what it draws, never a chapter: move the shapes that both use to a module of their own. aula puts the one mobject (`m.VGroup` for more) on `theme.picture.background` in the 16:9 frame and draws one frame in the browser. It gets no scene: no `play`, no `wait`, no narration. Do not write the title in it. `aula check` runs it with the whole video, not with one chapter.
- `title` and `heading` are a ``say`…` ``, not a string.
- A `draft` is hidden from the site, but its code stays in the site files. To keep a video out, remove its import.
- Each chapter `id` is unique in the video.

### Fonts

The font files are in `theme.picture.fonts`: `{ family, file, weight?, style? }`. The files of a kit, a series and a video add up. aula reads TTF and OTF only, not WOFF, WOFF2 or TTC.

| Role | Theme fields | Texts | Default |
| --- | --- | --- | --- |
| body | `bodyFont`, `bodyWeight` | Every text with no other role, the numbers, the text parts of `Tex`. | Nunito Sans 400 |
| heading | `headingFont`, `headingWeight` | The cards and the docked heading; `role: "heading"`. | Nunito Sans 700 |
| mono | `monoFont`, `monoWeight` | `m.Code`, `\texttt`, `font: "Monospace"`, `role: "mono"`. | JetBrains Mono 400 |

- A text names a family in `font`. A weight or italic with no face is an error. `slant: m.OBLIQUE` is a faux italic. The built-in families have no italic face.
- Make each text in the timeline of a chapter: the video fonts exist only while a chapter runs (`text-outside-chapter`).
- Check the licence of a font before you add it.

## A series and a library: `AulaSeries`, `AulaLibrary`

`AulaSeries({ id, title, description?, videos, theme? })` lists its videos, in order. `AulaLibrary({ id, title, description?, series, theme? })` lists its series, in order ([The order of the videos](./web.md#the-order-of-the-videos)).

The theme of a video is `m.theme`, then the theme of the root's `aula.json`, then the library, then the series, then the video. For each field, the nearest part wins. The font files, the lexicon and the rules add up ([Themes](./kits.md#themes)).

## Limits

The engine is wasm32. A scene over a limit gets an error at the call, with the fix.

| Limit | Value | Fix |
| --- | --- | --- |
| Nested groups | 500 | One flat group. |
| Nested animations | 100 | One flat `Succession` or `AnimationGroup`. |
| Curves of one object | 100 000 | Fewer points. |
| Shapes in one frame | 20 000 | Many small marks as one path. |
| Tokens of one narration text | 4 096 | Shorter paragraphs, heading or title. |
| Recording of one chapter | 1 GiB of outlines | Fewer objects or points in the move. Shift, scale and fade store no outline. |

## Differences from Manim CE

- Points have two dimensions. aula draws in 2D: there is no z, 3D or camera class.
- A mobject has one fill colour and one stroke colour. There are no background strokes and no sheen. `Group` is a `VGroup`.
- `s.fadeAll({ keep })` fades everything except the docked heading and `keep`. Its Manim length is 1 in a move, and 0.5 s outside.
- A subclass of `m.Animation` runs in JavaScript (make it with `new`). The engine runs the built-in animations and does not call their hooks.
- `VDict` and `Graph` use `get(key)` for `[key]`. `printFamily` returns the text.
- `Graph` layouts are computed by aula, not networkx: the positions differ from Manim. `"planar"` is an error.
- `plot` takes no `discontinuities`: use `m.ParametricFunction`.
- `getUpdaters` gives only what `addUpdater` added. A copy has no updaters.
- The parameter `function` is `func`, and `var` is the value: JavaScript reserves the words.

## Names that are not in Manim

`packages/aula/test/manim-ce.test.ts` reads this table: each name of `m`, of a mobject or of `s` is in Manim CE or here.

| aula names | Reason |
| --- | --- |
| `card`, `chapterCard`, `dockedHeading`, `NUMBER_GAP`, `theme`, `mergeTheme` | The presentation of every video ([Replace the card](./kits.md#replace-the-card)). |
| `Scene.fadeAll` | Fades everything except the docked heading. |
| `Scene.warn`, `Scene.warnings` | The findings of a kit. |
| `Mobject.left`, `Mobject.right`, `Mobject.top`, `Mobject.bottom`, `Mobject.bounds` | The edges as numbers. |
| `FRAME_WIDTH`, `FRAME_HEIGHT` | Manim's `config.frame_width` and `config.frame_height`. |
| `easeInSine`, `easeOutSine`, `easeInOutSine`, `easeInQuad`, `easeOutQuad`, `easeInOutQuad`, `easeInCubic`, `easeOutCubic`, `easeInOutCubic`, `easeInQuart`, `easeOutQuart`, `easeInOutQuart`, `easeInQuint`, `easeOutQuint`, `easeInOutQuint`, `easeInExpo`, `easeOutExpo`, `easeInOutExpo`, `easeInCirc`, `easeOutCirc`, `easeInOutCirc`, `easeInBack`, `easeOutBack`, `easeInOutBack`, `easeInElastic`, `easeOutElastic`, `easeInOutElastic`, `easeInBounce`, `easeOutBounce`, `easeInOutBounce` | Manim's `rate_functions.ease_*`, which `from manim import *` does not import. |
| `add`, `sub`, `mul`, `norm` | NumPy operators on points. |
| `METHOD_SELF`, `METHOD_FUNC` | Types only: Python's `__self__` and `__func__`. |
| `Image` | A picture file ([Images](#images)). |
| `PlotMobject` | The class of what `plot` makes. |
| `Mobject.getPoints` | Manim's `points` attribute. |
| `VDict.get`, `VDict.has` | Python's `vdict[key]` and `key in vdict`. |

## Out of scope

`packages/aula/manim-ce.json` lists the Manim CE API. `packages/aula/test/manim-ce.test.ts` fails when a CE name is not in `m` and not in this table.

| CE names | Reason |
| --- | --- |
| `manim.mobject.three_d.three_dimensions`, `manim.mobject.three_d.polyhedra`, `manim.mobject.three_d.three_d_utils`, `ThreeDAxes`, `manim.scene.three_d_scene`, `IN`, `OUT`, `Z_AXIS`, `Mobject(dim)`, `Mobject.depth`, `Mobject.getZ`, `Mobject.setZ`, `Mobject.matchZ`, `Mobject.matchDepth`, `Mobject.scaleToFitDepth`, `Mobject.stretchToFitDepth`, `Mobject.getZenith`, `Mobject.getNadir`, `Mobject.become(matchDepth)`, `Mobject.rotate(axis)`, `Mobject.setZIndexByZPoint3D`, `Rotate(axis)`, `VMobject.setShadeIn3d`, `Mobject.poseAtAngle`, `Mobject.rotateAboutOrigin(axis)`, `VMobject.rotate(axis)`, `VMobject(shadeIn3d)`, `Rotating(axis)`, `Transform(pathArcAxis)`, `TipableVMobject(normalVector)`, `Arrow.getNormalVector`, `Arrow.resetNormalVector`, `quaternionMult`, `quaternionFromAngleAxis`, `angleAxisFromQuaternion`, `quaternionConjugate`, `rotationMatrix`, `rotationMatrixTranspose`, `rotationMatrixZxz`, `zToVector`, `getUnitNormal`, `cartesianToSpherical`, `sphericalToCartesian`, `getShadedRgb`, `rotateVector(axis)`, `pathAlongArc(axis)`, `perpendicularBisector(normVector)`, `CoordinateSystem(dimension)`, `CoordinateSystem.getZAxis`, `CoordinateSystem.plotSurface`, `Axes.plotLineGraph(zValues)`, `NumberLine.rotateAboutZero(axis)`, `NumberLine.rotateAboutNumber(axis)`, `ArrowVectorField(zRange)`, `ArrowVectorField(threeDimensions)`, `StreamLines(zRange)`, `StreamLines(threeDimensions)` | 3D: aula draws in 2D. |
| `manim.renderer.cairo`, `manim.scene.moving_camera_scene`, `manim.scene.zoomed_scene`, `Scene(cameraClass)`, `Scene.camera` | Cameras: only the [camera mode](./chapters.md#camera-modes) moves the content. |
| `manim.mobject.types.image_mobject`, `RESAMPLING_ALGORITHMS`, `manim.utils.images`, `Mobject.getImage`, `Mobject.show`, `Mobject.saveImage`, `Scene.getImage`, `Scene.show`, `VMobject.colorUsingBackgroundImage`, `VMobject.getBackgroundImage`, `VMobject.matchBackgroundImage`, `VMobject(backgroundImage)`, `manim.mobject.svg.svg_mobject`, `VMobject.setStyle(backgroundImage)`, `VectorField.getColoredBackgroundImage` | Manim's image and SVG API: use [`m.Image`](#images). |
| `manim.mobject.opengl.dot_cloud`, `manim.mobject.opengl.opengl_point_cloud_mobject`, `manim.manager`, `RendererType`, `manim.utils.file_ops`, `manim.utils.config_ops`, `manim.utils.iterables`, `Scene.updateMeshes`, `ParametricFunction(useVectorized)`, `earclipTriangulation`, `ManimColorDType` | The OpenGL renderer and Python or NumPy internals. |
| `manim.scene.vector_space_scene`, `Scene(renderer)`, `Scene(alwaysUpdateMobjects)`, `Scene(randomSeed)`, `Scene(skipAnimations)`, `Scene.renderer`, `Scene.render`, `Scene.setup`, `Scene.tearDown`, `Scene.construct`, `Scene.nextSection`, `manim.scene.section`, `manim.scene.scene_file_writer`, `manim.timeline`, `Scene.addSubcaption`, `Scene.play(subcaption)`, `Scene.play(subcaptionDuration)`, `Scene.play(subcaptionOffset)`, `Scene.addSound`, `manim.utils.sounds`, `Scene.wait(stopCondition)`, `Scene.waitUntil`, `Wait(stopCondition)` | The narration clock and its items replace the scene classes, the timeline, sounds, subtitles and wait conditions. |
| `Scene.interactiveEmbed`, `Scene.interact`, `Scene.embed`, `Scene.checkInteractiveEmbedIsValid`, `Scene.onMouseMotion`, `Scene.onMouseScroll`, `Scene.onMouseDrag`, `Scene.onMousePress`, `Scene.onKeyPress`, `Scene.onKeyRelease`, `Scene.mouseScrollOrbitControls`, `Scene.mouseDragOrbitControls`, `Scene.setKeyFunction` | Interactive windows. |
| `manim._config`, `manim.utils.commands`, `manim.plugins`, `SCENE_NOT_FOUND_MESSAGE`, `CHOOSE_NUMBER_MESSAGE`, `INVALID_NUMBER_MESSAGE`, `NO_SCENE_MESSAGE`, `QUALITIES`, `DEFAULT_QUALITY`, `EPILOG`, `CONTEXT_SETTINGS`, `SHIFT_VALUE`, `CTRL_VALUE` | The Manim command and its settings: use `m.FRAME_WIDTH` and `m.FRAME_HEIGHT`. |
| `manim.utils.tex`, `manim.utils.tex_templates`, `manim.mobject.text.typst_mobject`, `MathTex(texEnvironment)`, `Tex(texEnvironment)`, `SingleStringMathTex(texEnvironment)`, `SingleStringMathTex(texTemplate)`, `BulletedList(texEnvironment)` | TeX templates, environments and Typst: MathJax typesets each part alone ([Formulas](#formulas)). |
| `Mobject.animationOverrideFor`, `Mobject.addAnimationOverride`, `overrideAnimate`, `Mobject.setDefault`, `Mobject.initColors`, `Mobject.generatePoints`, `VMobject.initColors`, `VMobject.applyFunction(function)`, `Scene.addMobjectsFromAnimations`, `Scene.compileAnimations`, `Scene.compileAnimationData`, `Scene.beginAnimations`, `Scene.isCurrentAnimationFrozenFrame`, `Scene.getMovingMobjects`, `Scene.getMovingAndStaticMobjects`, `Scene.updateToTime`, `Scene.validateRunTime`, `Scene.getRunTime`, `Scene.restructureMobjects`, `Scene.getRestructuredMobjectList`, `Text.initColors`, `SingleStringMathTex.initColors`, `Animation.setDefault`, `overrideAnimation`, `Animation(useOverride)`, `Succession.updateActiveAnimation`, `Succession.nextAnimation`, `Arc.generatePoints`, `Arc.initPoints`, `AnnularSector.generatePoints`, `AnnularSector.initPoints`, `Annulus.generatePoints`, `Annulus.initPoints`, `Line.generatePoints`, `Line.initPoints`, `ParametricFunction.generatePoints`, `ParametricFunction.initPoints`, `ImplicitFunction.generatePoints`, `ImplicitFunction.initPoints`, `Annulus(markPathsClosed)`, `Rectangle(markPathsClosed)`, `Rectangle(closeNewPoints)` | Hooks and steps inside Manim's constructors, `play` and `Succession`, and global defaults: give options in each call. |
| `Mobject.applyFunction(function)`, `Mobject.applyFunctionToPosition(function)`, `Mobject.applyFunctionToSubmobjectPositions(function)`, `Mobject.applyComplexFunction(function)`, `Variable(var)`, `binarySearch(function)` | Reserved words of JavaScript: the parameter is `func`, `f` or the first positional argument. |
| `VMobject(backgroundStrokeColor)`, `VMobject(backgroundStrokeOpacity)`, `VMobject(backgroundStrokeWidth)`, `VMobject.setBackgroundStroke`, `VMobject.setStroke(background)`, `VMobject.setStyle(backgroundStrokeColor)`, `VMobject.setStyle(backgroundStrokeWidth)`, `VMobject.setStyle(backgroundStrokeOpacity)`, `VMobject.getStrokeRgbas(background)`, `VMobject.getStrokeColor(background)`, `VMobject.getStrokeWidth(background)`, `VMobject.getStrokeOpacity(background)`, `VMobject.getStrokeColors(background)`, `VMobject.getStrokeOpacities(background)`, `VMobject(sheenFactor)`, `VMobject(sheenDirection)`, `VMobject.setStyle(sheenFactor)`, `VMobject.setStyle(sheenDirection)`, `VMobject.setSheen`, `VMobject.setSheenDirection`, `VMobject.rotateSheenDirection`, `VMobject.getSheenFactor`, `VMobject.getSheenDirection`, `VMobject.getGradientStartAndEndPoints`, `Brace(backgroundStrokeWidth)`, `Brace(backgroundStrokeColor)` | Background strokes and sheen: a path has one fill and one stroke. |
| `VMobject.alignPoints(vmobject)`, `VMobject.pointwiseBecomePartial(vmobject)` | `Mobject` and `VMobject` are one class: the parameter is `mobject`. |
| `Text(font)`, `Text(t2f)`, `Text(warnMissingFont)`, `Text.fontList`, `MarkupText(font)`, `MarkupText(warnMissingFont)`, `MarkupText.fontList`, `registerFont`, `Text(disableLigatures)`, `MarkupText(disableLigatures)`, `Text(shouldCenter)`, `MarkupText(shouldCenter)`, `SingleStringMathTex(shouldCenter)`, `Text(useSvgCache)`, `MarkupText(justify)` | Fonts and text layout: aula uses its own and the video's fonts ([Fonts](#fonts)), with no ligatures, no SVG step and no justify. |
| `Code(codeFile)`, `Code.getPygmentsStyle`, `Code.getStylesList` | `Code` takes `codeString` and bat's `"dark"` or `"light"`. |
| `DecimalNumber(mobClass)`, `DecimalNumber(digitBuffPerFontUnit)`, `DecimalNumber(unitBuffPerFontUnit)`, `DecimalNumber(showEllipsis)`, `DecimalNumber(includeBackgroundRectangle)` | Numbers are body text: put a `Text` or `BackgroundRectangle` next to them. |
| `Animation.copy` | An animation plays one time. |
| `ChangeSpeed.addUpdater(index)` | Updaters run in the order of `addUpdater`. |
| `ManimColor.gradient` | Manim CE raises `NotImplementedError`: use `m.colorGradient`. |
| `StreamLines.startAnimation(lineAnimationClass)` | The flow is always a passing flash. |
