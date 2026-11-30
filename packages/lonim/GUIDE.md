# Writing a visual script

The animation API is Manim CE. Everything Manim is `m.<ManimName>`: a scene imports only `m` and `defineScene` (`import { m, defineScene } from "@beff/lonim"`). Classes keep their names; snake_case names are camelCase.

Call classes without `new` (`m.Circle({ radius: 1 })`, `m.FadeIn(mob, { shift: m.UP })`). Positional arguments keep Manim's order. Keyword arguments go in one last object with Manim's names in camelCase (`mob.nextTo(a, m.UP, { buff: 0.1 })`, `s.play(a, b, { runTime: 2 })`). Omitted arguments have Manim's defaults. `mob.animate`, `mob.width`, `mob.height` and `mob.submobjects` work as in Manim. These are the intentional differences:

- **Narration:** `defineScene`, `s.paragraph`, `s.say`, `s.show` and `s.todo` are ours. The narration clock sets the time of each `s.play`. There is no `construct` method and no `self`.
- **`s.fadeAll({ keep })`** fades the picture out. Manim's `clear` removes it with no animation.
- **Points have two dimensions:** `[x, y]`. JS has no operators for arrays, so `m.add`, `m.sub`, `m.mul`, `m.norm` and `m.lerp` are functions.
- **Colours** are `"#RRGGBB"` strings. The engine has only `m.WHITE`, `m.BLACK` and `m.YELLOW`. The kit palette (`kit.BG`, `kit.INK`, `kit.DIM`, `kit.FAINT`, `kit.ASSET`, `kit.LIAB`, `kit.CASH`, …) replaces Manim's other colour names.
- **Text** uses the house font. There is no `Tex` or `MathTex`.
- **Kit components** (`kit.BalanceSheet`, `kit.figure`, `kit.ruler`, …), `m.options`, `m.component` and `m.fail` are ours.
- **The chrome** (title card, chapter card, docked heading) is drawn by the engine with the `theme` of the workspace: the module named by `"theme"` in the `"lonim"` field of the root `package.json` (here `example-kit`).
- **Lint marks** (`markNode`, `markExempt`, `markDimOk`, `markStrike`, `setCheck`) and `setRefit` are ours.
- **Names with no Manim equivalent:** `left()`, `right()`, `top()`, `bottom()` (numbers), `bounds()`, `fitWidth`, `takePath`, `becomePointsOf`, `m.Polyline`, `m.TippedLine`, `m.SmoothCurve`, `m.CurveThrough` and `m.settle`.
- **Lottie limits:** the Manim classes and options that the Lottie builder cannot draw are not exported.

The narrator already says every word. The video has one job: it makes the *mechanism* visible. It shows what connects to what, what moves, what grows or drains, what blocks what, and what is bigger than what. A viewer with the sound off must be able to say what happens in each section. A video that puts the key phrases of the narration on screen is a slideshow. It fails, even if its animation is good.

## Script and pictures are written together

Each video is one project: a module that calls `defineProject` (see the [README](https://github.com/lucasavila00/lonim#readme)). Each section of the video is one scene module, listed in order in `sections`: the script, the storyboard and the animations (see [Scene format](#scene-format)). These rules apply to its `say` text. Write the script together with its storyboard, for a listener who *watches at the same time*. Do not read the source article aloud and add pictures after: article text is dense, ordered for reading, and never refers to a picture. The article (`article` of `defineProject`) sets the topic and scope. Build the script from the workspace's source documents, and use their concrete examples.

The sources are the truth for **content**. Flag ambiguities in them; do not guess. The script is free in **wording, order and emphasis**.

- **Faithful:** every claim, number, date, name and attribution comes from the sources. Add nothing. Keep a speaker's claims separate from external verification in the script ("the host argued…", "authorities announced…"). Each sentence that comes from external verification (a fact check, the IMF, the Fed) names its source in the narration. Then the listener does not hear it as the speaker's claim. Keep the distinctions of the article: who said what, what was established and what was not. If the picture cannot carry a detail, remove the detail; do not invent support for it. If the speaker lists items without an order, do not add a causal or escalation order to them.
- **Spoken:** use short sentences, one idea per paragraph and plain words. Define a term when the picture first shows it.
- **Paired with the picture:** each paragraph is one narration cue and one visual idea. Put the sentences in the order that the picture changes. Refer to what is on screen when it helps ("watch the cash slice", "the right-hand column", "this gap"); do not describe the abstraction again. Let the picture carry what it shows well. The voice adds the reason.
- **Paced for the picture:** make a paragraph long enough for its moves (about one move per 2 s of speech), and no longer. A new paragraph adds a short pause. A heading adds a chapter pause.
- **Sourced:** each paragraph names its sources in `s.paragraph({ sources })`: strings that name the documents behind it (for example, paths). lonim keeps them as opaque annotations: nothing resolves or checks them. A workspace that wants its sources to exist checks that itself. Write `"recap"` for a paragraph that only repeats earlier paragraphs. `lonim script` prints them after each paragraph. `lonim check` requires them. Reviewers verify each claim against them. Remove a sentence that has no source.
- **Do not attach general mechanisms to named institutions.** If the sources explain a mechanism in general (fire sales, the loss loop), draw it on an unnamed bank. Put a name on the picture only for what the sources say happened to that institution. A summary can compress who did what. Before you draw such a sentence as a mechanism for everyone, read the fuller source and draw only the actors that it names. Also, do not draw outcomes that the sources do not state. For example, do not show shareholders wiped out when the sources say only that they were excluded from protection.
- **Open questions stay open.** The speaker can only ask, doubt, forecast or propose something, or a measure can be only scheduled. Then the picture must not settle it. Draw the uncertain part dashed or partial (an "expected" block, an uncertain end), and tag it with whose view it is. Do the same for magnitudes that nobody gave (no "nearly flat" nets, no "exactly matches").
- **Dashes mean uncertainty only.** Use a dashed outline only for what is claimed, forecast, proposed, scheduled or unknown. Always tag it with whose view it is. Draw measured gaps and real limits solid.
- **Recaps keep attribution.** A recap sentence that repeats the speaker's opinion still says that it is his opinion ("the host argued…"). A recap never changes a claim into a plain fact. Its wording never goes beyond the strongest sourced sentence that it restates.
- **Recaps keep open questions open.** A recap shows an open question again in its open state. It never settles it.
- **Size comparisons need a source.** "Biggest", "most", "largest share" and similar words need a source that makes the comparison. If there is no source, remove the comparison.
- **Spatial words match the layout.** If the script says "down the chain", "the step above" or "on the left", lay out the picture that way. Change the layout, not the words.
- **Abbreviate long names.** Give a name of three or more words a short label (BoE, SVB). Long names break the label rules.
- **Length:** aim for 4–6 minutes of narration. This is a target, not a rule.
- **Structure:** each section starts with its heading (the `heading` of `defineScene`; each heading becomes one scene), then paragraphs. The title comes from `title` of `defineProject`. Do not use lists, tables or quotes. If Kokoro can read a number incorrectly, write it as it must be spoken.

Do not narrate while writing the script and storyboard. `lonim check` and `lonim timeline` estimate the timings from the script text at Kokoro's measured speaking rate (about 17 characters a second), so they work without narration. Narrate only when the scene is built: `lonim build` narrates first, then checks again with the real timings.

## Video structure

All videos have the same light frame, so viewers know how to watch them:

1. **Title**, then an **opening hook**. The first move shows the central object of the video (the bank's balance sheet, the cost chain) and the question that the video answers. Show the object; do not list an agenda.
2. **Chapters**: one `##` section per idea. Headings move into the corner and become the section label.
3. **Recap, always last**: one or two final paragraphs with `sources: ["recap"]`. The check requires the script to end with a recap. The recap:
   - brings back the two or three core objects of the video, not new pictures;
   - shows them side by side at readable size. Use the kit's `kit.recap(...)` for the layout: it scales each object to fill an equal panel (never miniatures). `columns: [2, 1]` stacks wide pictures, so that they fill the height;
   - plays the key motion of each object again, one time, while its sentence is spoken;
   - adds no new facts and no new labels.

## The test for every paragraph

Ask: *"With the sound off, what does a viewer understand from this picture?"* If the answer is "they read the words 'loss still there'", the paragraph fails. If the answer is "they see cash pour into the bank, payments flow out, and a hole in the assets stay exactly the same size", the paragraph passes.

## Required

1. **One metaphor per idea, for the full idea.** Choose a concrete picture: a reservoir, a balance-sheet stack, a pipe, a timeline with blocks or a fence. Keep it while the narration develops the idea, so each sentence changes something that the viewer already understands. Use a new picture only when the narration moves to a new idea.
2. **Quantities move.** Levels rise and fall, blocks grow and shrink, dots flow. Show comparison by size, position or count, never by a sentence.
3. **Cause → effect happens on screen, in order.** If A causes B, animate A, then B as it reacts to A. Feedback loops loop: the thing that drains comes back and drains more.
4. **Each element appears on the `say` row that names it.** It stays long enough to be read: the engine flags all objects shown for less than 1.5 s.
5. **Text names things in the picture.** Labels have a maximum of three words. Use nouns ("deposits", "Bank B", "insured"), numbers, axis names, dates and attributions ("Smith's view"). Labels never state a conclusion.
6. **Show a contrast as two pictures side by side that behave differently**, not as "A ≠ B".
7. **Pictures obey their own accounting on every object, not only on balance sheets.** A payment that includes repayment decreases the debt by exactly that part. Draw interest as a separate part of the payment. Piles that show amounts keep their proportions. Countable groups (figures, bars, slices) match the stated proportions. On a balance sheet, each cash outflow removes an equal liability (withdrawals decrease deposits) or an equal amount of equity (losses). Each inflow adds one. A fire sale or a pawn gives less cash than the value of the asset, and equity absorbs the difference. If cash drains and nothing else moves, the picture claims that equity decreased. If the narration says that equity does not change, the geometry must show no change.
8. **Cause before effect, and no state from nowhere.** Put the picture in the order of the story: causes occur first, then the result. Make resets explicit: the sheet visibly rewinds. Zero equity is a cap of zero height. A hole appears only below the liabilities line.
9. **One symbol, one meaning; one word, one object.** A recurring device (a thread, a cap line, a dashed outline) has the same meaning each time. Define it one time in the storyboard header, and draw all other things differently. Do not use a word of the narration for two objects: if "cash" is the tank, it is not also the running balance. The numbers in the picture agree with the spoken numbers. Each colour also keeps one meaning in the full video: violet is only for institutions and rules (not companies).
10. **New objects grow out of existing ones.** When a section needs a new view (a time axis, a claims ladder), derive it visibly from the recurring object. For example, lift the loan block out of the balance sheet onto the time axis, or split the right-hand column into the claims ladder. Actors (regulators, management, courts) are figures or boxes that *do* something to the picture: push, cut, route, pay. They are not stamps.
11. **Mark illustrative numbers** (`kit.note("schematic units")`). Never show invented figures as data. Never add facts that the narration does not state. Each size, step or ruler that a move draws must agree with one of these: the narration speaks it, it is marked schematic, or it is drawn dashed and tagged with whose view it is. A schematic quantity never has the same value as a guessed number that nobody verified.

## Banned

- Narration phrases or paraphrases on screen ("payments made", "rights unchanged", "one-off decision ≠ unlimited insurance"). The engine flags labels over three words and labels that repeat three consecutive narration words.
- Pills, cards or boxes that contain only a key point, question or claim ("Does the contract allow a write-down?", "cash for today? not shown"). A box must show a *thing* that takes part in the mechanism: a bank, a depositor, an instrument.
- Lists of reasons as stacked labels with arrows into a title ("concentrated deposits / interest-rate risk / liquidity risk → SVB failure"). Show each cause as it acts on the bank.
- Decorative motion: circumscribes, indications and flashes that do not show a change of state.
- Quote boxes, crossed-out claims, question marks as content.
- Symbolic props that have meaning only with the narration: knobs, gauges, stamps, levers, glowing highlights, traced wires. A regulator acts when it pushes, cuts or routes the objects in the picture.
- Leftovers. When an object has done its job, fade it out completely. Half-faded ghosts, stray bars and old labels from earlier moves confuse the next picture.
- Recaps or overviews that make earlier pictures too small to read. A recap uses the existing objects at readable size.
- Too much density to read: more than approximately one move per 2 seconds, or more than approximately 8 labels on screen at 480p.

## Examples from the Bank Funding and Solvency pilot

| Narration | Bad (what the first pilot did) | Good |
|---|---|---|
| "New financing can sustain payments without repairing losses" | Three pills: "new financing" → "payments made", "loss still there" | A bank reservoir with a cash level and a visible hole in its asset side. A financing pipe refills cash while payment streams drain it. The hole stays exactly the same size all the time. |
| "A new deposit adds cash and an equal repayment obligation, leaving equity unchanged" | (kept) Balance-sheet columns: cash block and deposits block both grow by 15; equity block does not move | Same: use this as the model. The mechanism is in the geometry. |
| "Illiquidity: cash is insufficient to meet payments when due, even if assets exceed liabilities" | Bars "cash now" / "due now" plus the sentence "assets 100 > owed 90, solvent on paper" | The balance sheet is solvent (the assets stack is taller than the liabilities), but its cash slice is thin. A queue of payments due arrives. The cash slice runs out while the loan blocks stay locked. |
| "Withdrawals can force sales that realize losses, weaken capital and reinforce repayment fears" | A ring of five red labels connected by arrows | The bank's balance sheet: depositors leave → cash drains → the bank sells loans at a discount (the sale price is visibly smaller than the block) → the equity cushion absorbs the gap → more depositors leave, faster. The loop *is* the animation. |
| "Reported capital ratios establish neither immediate cash availability nor continued private funding" | "14%" with the words "cash for today? not shown" | A healthy equity cushion beside the cash slice of the same bank, which withdrawals empty. The cushion stays thick while the cash goes to zero. |
| "Coverage depends on … other deposits already held in the same category at each destination" | (mostly kept) Balance split into capped slots; one slot already partly filled overflows in red | Same, without the explanatory sentences. The overflow is the point. |
| "Contractual provisions do not settle whether their application was lawful" | Two question boxes with "≠" | The written-down AT1 claim stays erased. A separate court track runs beside it. Appeals enter the court, and their outcome stays open (an empty, undecided slot). The write-down itself does not change. |

## Scene format

Each section's scene module holds the script, the storyboard and the animations, in rows in time order. The `storyboard` of `defineProject` holds only the header: the recurring objects, symbols and colour rules.

```ts
import { m, defineScene } from "@beff/lonim";
import { kit } from "example-kit";

const ARTICLE = "docs/bank-funding-and-solvency.md";

export default defineScene(
  {
    heading: "A bank in two columns",
    metaphor: "the bank as a balance sheet: loans and a cash slice on the left, deposits and the equity cushion on the right",
  },
  (s) => {
    const sheet = kit.BalanceSheet(
      [kit.row("loans", 55, kit.ASSET), kit.row("cash", 12, kit.CASH)],
      [kit.row("deposits", 52, kit.LIAB)],
    );
    const schematic = kit.note("schematic units");
    s.add(sheet);

    s.paragraph({ sources: [ARTICLE], mechanism: "a deposit grows both sides equally, so equity does not move.", labels: ["loans", "cash", "deposits", "equity", "+15", "schematic units"] });
    s.say("When a customer deposits fifteen,");
    s.show("a +15 chunk leaves a customer figure and travels to the bank");
    s.play(kit.travel(plus, path), m.FadeIn(schematic), { runTime: 1.2 });
    s.say("cash grows by fifteen, and so does what the bank owes.");
    s.todo("cash and deposits both grow by 15; the equity cap keeps its height");
  },
);
```

The file has imports, plain constants (source paths, numbers) and one `export default defineScene(chapter, (s) => { … })`. Put every engine call in the body: the runner calls the body one time for each pass, with a new `s`. The body uses no host API: no `Date`, `Math.random` or `console`. The project module imports the default export and lists it in `sections`; `defineProject` checks that each one comes from `defineScene`. The file name is free: diagnostics name the module and its line.

Imports:

- `@beff/lonim`: `m` and `defineScene`. `m` holds the Manim names (shapes, `m.Text`, animations, directions, rate functions, vector helpers, `m.WHITE`, `m.BLACK`, `m.YELLOW`), `m.options`, `m.component`, `m.fail`, and the types `m.Mobject`, `m.Animation`, `m.Point`, `m.Color` and `m.Scene`. A scene imports nothing else from `@beff/lonim`.
- `example-kit`: `kit`, the kit as one namespace object, with the colours `kit.BG`, `kit.INK`, `kit.DIM` and `kit.FAINT` (see [Kit](#kit)).
- `./components.ts`: the components of this project, if it has them.

A name that `m` or `kit` does not have is an error: `tsc` and `oxlint` find it, and at run time the diagnostic names the near name (`did you mean m.Circle?`).

The chapter and the scene calls:

- `defineScene({ heading, metaphor }, body)`: the heading and the section metaphor, the one picture the section is built on.
- `s.paragraph({ sources, mechanism, labels })`: starts a paragraph. Its sources, its mechanism (what the viewer must understand, in one sentence) and its labels (every word that may be on screen during the paragraph, each at most three words, never a narration phrase).
- `s.say(text)`: the next words of the narration. The rows of a paragraph are joined with one space. The code below a `say` starts on its first word.
- `s.todo(note)`: a move with no animation yet. Its text is the storyboard note: what changes on screen. `lonim build` stops while a `todo` is open.
- `s.show(note)`: a finished move. It keeps the note, and its animation code follows it. A `show` with no `play` is a hold.
- `s.play(...animations, { runTime })`: plays the animations together. `runTime` is in seconds (default 1, as in Manim).
- `s.add(...mobjects)`, `s.remove(...mobjects)`: put objects on screen or take them off without animation.
- `s.wait(duration)`: holds the picture (default 1 s).
- `s.fadeAll({ keep })`: fades everything except the docked heading and the objects in `keep`.
- `s.canvas()`: everything on screen except the docked heading, as one group.
- `s.time`: seconds since the section start (0 in the text pass). The text must not depend on it.

Rules:

- Write each `say`, `todo` and `show` on one line.
- Put all code of a move below its note: its `const`, `add`, `play` and `remove`. A move is the lines from its `say` to the next `say`. Objects for the whole section go at the start of the body, before the first `paragraph`.
- Do not use cue numbers or quoted phrases. To start a move on a later word, split the `say` row there.
- Write the script and the notes before any animation code: the writer writes `say` and `todo` rows only.
- A scene agent changes each `todo` to `show` and adds its code. It does not change the words: `lonim guard <project>` compares the spoken text with `origin/main`.

`lonim check <project>` validates the text. Each paragraph needs a mechanism, sources and at least one move. Labels have a maximum of three words and must not repeat the narration. The check prints the narration length; 4–6 minutes is a target, not a rule. With the word timings (or their estimate), it flags moves of one paragraph less than 1.2 s apart. It also flags slide vocabulary in notes ("bullet", "caption", "pill", "text appears", ...), and a paragraph that draws something dashed but has no attribution label (a label with "view", "claim", "forecast", "estimate", "proposed", "external", "schematic", or a name with "'s"). `lonim lint` flags on-screen text that is not in the paragraph's labels. Every message has a code and names its scene module line (see [Errors and codes](#errors-and-codes)). A passed check is necessary, but not sufficient: the reviewer agent decides whether the pictures explain.

Types describe shapes only: the chapter, a paragraph, options objects, `m.Point` (a pair of numbers) and `m.Color` (a string). Order and state rules (a `say` before the first `paragraph`, an animation that plays two times) are runtime checks. `lonim check` and `lonim lint` find them with a diagnostic that gives the fix. CI also runs `tsc`.

## Why flat calls, not JSX

- One `say`, `show` or `todo` is on each line. Thus `grep -n 's\.say(' <scene>.ts` prints the script, and every finding has one line address.
- Animation is sequential and has state: each move changes the objects that the next move uses. JSX describes a tree, so each move would need its own closure.
- Node runs `.ts` files as they are. It does not run `.tsx` files.

## Kit

A kit is a userspace package of components, palette and `theme`. Each workspace writes its own; lonim ships none. This repository's example kit is `example-kit` (`packages/example-kit/*.ts`): only what the example projects need. `index.ts` exports `kit`, one namespace object of all files (`kit.ts`), and `theme`. The colour meanings are in `palette.ts`. The doc comment of each export says what it draws and its arguments.

- `palette`: the colour meanings, the house colours `BG`, `INK`, `DIM` and `FAINT`, `theme` (the colours and sizes of the chrome that the engine draws), `exempt` and `dimOk`.
- `balance_sheet`: `BalanceSheet` and `row`; `to({...})` changes rows, and `only` stages a move.
- `flows`: pipes, `Stream`, ropes and `travel`.
- `slots`: `Slot`, an insurance slot with a cap line.
- `glyphs`: figures and props.
- `layouts`: arrows, pills, cards, chips, `note` and `Ladder`.
- `recap`: `recap` and `placeRecap`, the closing layout.

A component is an exported function. Its optional arguments are one last options object. An exported options interface gives the names, types and comments, and one defaults object gives the default values. `parsers.ts` lists the interface, and Beff generates its validator.

```ts
import { m } from "@beff/lonim";
import { type FiniteNumber, Parsers } from "./parsers.ts";
import { VIOLET } from "./palette.ts";

export interface FigureOptions {
  color: m.Color;
  scale: FiniteNumber;
  /** The name underneath. `null`: no name. */
  label: string | null;
  /** The font size of the label. */
  size: FiniteNumber;
}

const FIGURE: m.Plain<FigureOptions> = { color: VIOLET, scale: 1.0, label: null, size: 17.0 };

/** A person: head and shoulders, with an optional label underneath. Child 0 is the glyph. */
export function figure(given: Partial<m.Plain<FigureOptions>> = {}): m.Mobject {
  const o = m.options("Figure", given, FIGURE, Parsers.FigureOptions);
  const head = m.Circle({ radius: 0.13 }).setFill(o.color, { opacity: 0.85 });
  const shoulders = m.AnnularSector({ innerRadius: 0, outerRadius: 0.24, angle: Math.PI })
    .setFill(o.color, { opacity: 0.85 })
    .nextTo(head, m.DOWN, { buff: 0.04 });
  const body = m.VGroup(head, shoulders).scale(o.scale);
  const group = m.VGroup(body);
  if (o.label !== null) group.add(m.Text(o.label, { fontSize: o.size, color: o.color }).nextTo(body, m.DOWN, { buff: 0.08 }));
  return group;
}
```

Rules:

- A picture that only one project uses goes in that project's `components.ts`. A component that a second project needs moves to the kit: move the function, and call it as `kit.<Name>`. Recurring metaphors are kit components; do not copy them between scenes.
- Kit files and `components.ts` import `m` from `@beff/lonim`, as scenes do. Kit files import other kit files with a relative path (`./palette.ts`). A kit exports one namespace object, as `example-kit` exports `kit`.
- Names follow Manim: functions and methods are camelCase. Components start with a capital letter when they work as a Manim class (`BalanceSheet`, `Slot`).
- `m.options(name, given, defaults, parser)` reads an options object. `parser` is the Beff validator of the options interface (`Parsers.<Name>Options` from the package's `parsers.ts`; add the interface there). It rejects an unknown key and a wrong type, and names the near key (`E-KIT-OPTION`). A project's `components.ts` needs a parser the same way.
- A Beff `number` accepts NaN and Infinity. Type each numeric option as `FiniteNumber`, a Beff number format that `parsers.ts` declares (`NumberFormat<"FiniteNumber">`, listed in `numberFormats` in `beff.json`, with `Number.isFinite` as its validator). Then the parser rejects NaN and Infinity. The format is a branded type: type the options argument as `Partial<m.Plain<Options>>` and the defaults as `m.Plain<Options>`, so that scenes and defaults give plain numbers.
- `m.component(name, mob, methods)` makes a component. It works as a Mobject (its group `mob`) and has the `methods`. Reading a property that it does not have is an error.
- `m.fail(code, message, { got, allowed })` stops the scene with a diagnostic at the scene line. The code is `E-KIT-<COMPONENT-PROBLEM>`. Give `got` and `allowed`, so that the hint names the near value.
- `mob.setCheck(fn)`: a rule on the picture. `lonim lint` calls `fn` at each held still. It returns a string that says the problem, or `null` (`W-LINT-COMPONENT`).
- `mob.setRefit(fn)`: `fn(scale, oldCenter, newCenter)` updates the component's own geometry when `recap` scales or moves it.
- Kit tests are `packages/example-kit/*.test.ts` (Vitest). A project tests its `components.ts` the same way. Components need no scene, so most tests need no setup. To test a full section, call `runScene(scene, pass)` from `@beff/lonim`, the function that the runner uses (a text pass: `{ kind: "text", theme, section, count }`).
- Scene and kit edits need no compile. Only an engine change (`crates/`) needs Rust.

## Errors and codes

Every command (JS errors, engine rules, `check`, `lint`, `guard`, `validate`, build and web failures) prints the same diagnostic format:

```
error[E-KIT-UNKNOWN-BLOCK]: BalanceSheet.block: no block "lons" on the balance sheet; blocks: loans, equity, shortfall
 --> packages/example-videos/examples/demo/a-demo.ts:6:9
  |
6 |   sheet.block("lons");
  |         ^
  = in block (packages/example-kit/balance_sheet.ts:320:25)
  = hint: did you mean "loans"?
```

- The severity is `error` or `warning`. The code is stable.
- The first location is always the scene line. Kit frames follow as `= in …`. The caret is under the called name.
- A `check` or `lint` finding points at the `play`, `say` or `paragraph` line that caused it.
- Text problems that do not stop the scene (an empty `say`) are all reported in one run.
- Read the hint first: it gives the near name or the fix. Fix the first error first; a later error can come from it.
- `lonim check --json`, `lonim lint --json` and `lonim validate --json` print one JSON document: each diagnostic has `severity`, `code`, `message`, `location` (`file`, `line`, `column`), `source`, `stack`, `hint` and `related`, then a summary.
- `lonim validate` fails on any error. Warnings do not fail it. `lonim check` and `lonim lint` fail on any finding, and a render fails while a warning remains.

JS and engine argument errors:

- `E-JS-SYNTAX`: the file does not parse.
- `E-JS-IMPORT`: a module does not export the imported name (a scene imports only `m` and `defineScene` from `@beff/lonim`).
- `E-JS-REFERENCE`: a name is not defined; engine names are on `m` (`m.Circle`), kit names on `kit`.
- `E-JS-TYPE`: a JS type error, such as a call of something that is not a function (a misspelled `m.Circel`).
- `E-JS-RANGE`: a JS range error, such as too much recursion.
- `E-JS-ERROR`: another JS error.
- `E-JS-THROW`: the code threw a value that is not an Error; kit code uses `m.fail`.
- `E-JS-ARGUMENT`: an argument has the wrong type, a number is not finite, or an options object has an unknown or missing key.
- `E-JS-ANIM-USED`: an animation was played already or is in another animation; make a new one for each play.

Kit errors (the first three come from the engine helpers; the others are the example kit's):

- `E-KIT-UNKNOWN-NAME`: a component or a Mobject has no property with that name.
- `E-KIT-OPTION`: `m.options` got a non-object, an unknown option or a wrong type.
- `E-KIT-FAIL`: `m.fail`, `m.options` or `m.component` was called wrongly.
- `E-KIT-UNKNOWN-BLOCK`: `BalanceSheet.block` names a block that the sheet does not have.
- `E-KIT-UNKNOWN-ROW`: `BalanceSheet.span` names a row that the sheet does not have.
- `E-KIT-BLOCK-STYLE`: an unknown block style, or `"hidden"` on a row that is not equity.
- `E-KIT-SIDE`: a balance-sheet side that is not `"a"` or `"l"`.
- `E-KIT-ROWS`: balance-sheet rows that are not an array of `row(...)`.
- `E-KIT-RECAP-COLUMNS`: the `recap` column counts do not add up to the number of objects.
- `E-KIT-RECAP-TOO-MANY`: more than three objects in `recap`, or more than two in a column.
- `E-KIT-UNKNOWN-FILL`: `Slot.fill` got an unknown fill kind.

Scene errors:

- `E-SCENE-NO-PARAGRAPH`: the scene has no `s.paragraph`, or a `say`, `todo` or `show` comes before the first one.
- `E-SCENE-EMPTY-PARAGRAPH`: a paragraph has no `s.say`.
- `E-SCENE-EMPTY-TEXT`: an empty heading, `say` or note.
- `E-SCENE-SAY-SPACES`: a `say` starts or ends with spaces.
- `E-SCENE-OVERRUN`: the section plays longer than its narration.
- `E-SCENE-REENTRANT`: a scene row is called from inside an updater or an animation function.
- `E-SCENE-TEXT-DEPENDS-ON-TIME`: the render pass wrote other text than the text pass (do not use `s.time` in a row).

Project, narration and tool errors:

- `E-NARRATION-STALE`: the narration of a section is out of date; run `lonim narrate`.
- `E-NARRATION-MISSING`: the project has no narration for the section; run `lonim narrate`.
- `E-NARRATION-PARSE`: `narration.meta.json` cannot be read; run `lonim narrate` again.
- `E-READINGS`: the script has math with no reading in the `readings` of `defineProject`.
- `E-PROJECT-DEFINE`: a `defineProject` field is wrong, such as a section that does not come from `defineScene`.
- `E-PROJECT-ENTRY`: the default export of the entry module is not a list of `defineProject` values.
- `E-PROJECT-SECTION`: the section number or name does not exist.
- `E-BUILD-<STEP>`: `lonim build` stopped at that step.
- `E-RENDER`: drawing or encoding the frames failed.
- `E-CLI-CUES`: the paragraph window of `lonim section --line N` is not in the section.
- `E-FILE-READ`, `E-FILE-WRITE`: a file cannot be read or written.
- `E-TOOL`: another tool failure, with its message.
- `E-ENGINE-PANIC`: an engine bug (a Rust panic), not a scene error. The command prints it and exits non-zero. Report it with the scene line.

Check warnings (`lonim check`, GUIDE rules):

- `W-CHECK-NO-METAPHOR`: the `defineScene` chapter has no metaphor.
- `W-CHECK-NARRATION-STALE`: the narration does not match the paragraphs.
- `W-CHECK-NO-MECHANISM`: a paragraph has no mechanism.
- `W-CHECK-NO-MOVE`: a paragraph has no `todo` or `show`.
- `W-CHECK-NO-SOURCES`: a paragraph has no sources.
- `W-CHECK-UNATTRIBUTED-DASHES`: a note draws something dashed, and no label says whose view it is.
- `W-CHECK-LONG-LABEL`: a label has more than three words.
- `W-CHECK-LABEL-ECHO`: a label repeats the narration.
- `W-CHECK-SLIDE-PATTERN`: a note uses slide vocabulary.
- `W-CHECK-MOVE-GAP`: a move starts less than 1.2 s after the move before.
- `W-CHECK-NO-RECAP`: the video does not end with a recap paragraph.

Lint warnings (`lonim lint`, on the narration clock):

- `W-LINT-LATE`: the code below a `say` starts more than 0.6 s after its first word.
- `W-LINT-BRIEF`: an object was readable less than 1.5 s.
- `W-LINT-SMALL`: the canvas is too small; scale the diagram up.
- `W-LINT-LOW`: the canvas sits low; move it up.
- `W-LINT-CROWDED`: more than 8 labels on screen.
- `W-LINT-RAW-TEXT`: text not made with `Text`.
- `W-LINT-LONG-LABEL`: a label on screen has more than three words.
- `W-LINT-ECHO`: a label on screen repeats the narration.
- `W-LINT-TINY-TEXT`: text too small to read.
- `W-LINT-OFF-FRAME`: text outside the frame.
- `W-LINT-ARROW-CROSSES-TEXT`: an arrow crosses text.
- `W-LINT-LINE-CROSSES-TEXT`: a line crosses text.
- `W-LINT-ARROW-THROUGH-BOX`: an arrow passes through a box.
- `W-LINT-OVERLAP`: two texts overlap.
- `W-LINT-COMPONENT`: a component's `setCheck` rule fails on a held still (for example, an unbalanced balance sheet).
- `W-LINT-GHOST`: an object stays at 5–60% opacity for more than 1 s; remove it, or mark it with `dimOk`.
- `W-LINT-STRADDLE`: a label partly overlaps a box that it does not name.
- `W-LINT-DUPLICATE`: one label text names two objects on a held still.
- `W-LINT-LABEL`: text on screen is not in the paragraph's labels.
- `W-LINT-LAYOUT`: another layout finding.

Guard warnings:

- `W-GUARD-TEXT-CHANGED`: the spoken text of a paragraph differs from the reference revision.

## Priorities

Teaching value is first: a very good, faithful script, and pictures that make each mechanism clear. Visual polish defects (a late motion, a bad transition, a small overlap) are also defects. Fix them when the fix is cheap, and do not accept them as part of the design. They are second priority: they never have priority over accuracy or understanding, and they do not block a video. Reviewers block a video for wrong or unsourced claims, a missing or misleading mechanism, or key content that is not readable. They report polish defects as lower-priority findings.

## Reviewer rubric

Script and storyboard review (before code), on `lonim script` and `lonim storyboard`:

1. Compare the script to its sources. Is each claim supported, with nothing added? Are distinctions and attributions kept? Is the script written for listening?
2. Then, for each paragraph, answer these questions:
   1. Is the mechanism correct and faithful to the narration?
   2. Does the picture show it without text?
   3. Does it use the section metaphor again?
   4. Is something a slide pattern?
   5. Can you build it with the kit at 480p, and is it readable?
3. Give a verdict: PASS, or a list of concrete changes. Each finding cites its `file:line`.

Render review (after code), on the contact sheets:

1. Do not read the narration first. Describe what each section shows.
2. Compare with the storyboard notes (`moves.md` in the review pack lists each still with its line and note) and the guide. Does each move agree with its note? Is something cluttered, unreadable, off-metaphor or a slide?
3. Give a verdict: PASS, or a list of concrete changes. Each finding cites its `file:line` and says if it is blocking or polish.
