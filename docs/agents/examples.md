# Examples

The examples are in [`examples`](../../examples). Each folder with `index.ts` is one video or one series, and `examples/index.ts` lists them all. A new example is a new line in its `videos`. Run the commands from the repository root with the folder of the example: `pnpm aula check examples/two-columns`, `pnpm aula check examples` (each example that is not a draft), `pnpm aula web examples`. The `first-video` examples use only `m`. The other examples use the components of the example kit, [`example-kit`](../../packages/example-kit). The small examples use the core rows only: `paragraph()`, `say` and `show`. CI runs `pnpm aula check examples` (and their sources) and the checks of `pnpm check`: format, typecheck, lint, knip, and the tests. Before you push a new example, run `pnpm format`. knip fails on an export that only its own file uses.

| Example | Folder | What it shows |
| --- | --- | --- |
| `first-video-draft` | [`examples/first-video-draft`](../../examples/first-video-draft) | The first example of the docs, as a script with storyboard notes and open moves. It uses only `m` and the chapter calls. The folder name has "draft"; it is not `defineProject({ draft: true })`. |
| `first-video` | [`examples/first-video`](../../examples/first-video) | The same script, finished, with only `m`. |
| `two-columns-draft` | [`examples/two-columns-draft`](../../examples/two-columns-draft) | A script with storyboard notes and no animation code: each move is an open ``` show`note``25%` ```. `aula web` plays it as an animatic. The folder name has "draft"; it is not `defineProject({ draft: true })` (refer to [Draft projects](./web.md#draft-projects)). |
| `two-columns` | [`examples/two-columns`](../../examples/two-columns) | The same script, finished: each `show` has its move function. It is a few seconds of video. |
| `two-columns-short` | [`examples/two-columns-short`](../../examples/two-columns-short) | A test fixture: the chapter of `two-columns`, with no pauses. The web tests of `aula web` play it to its end and edit it. |
| `series` | [`examples/series`](../../examples/series) | A series (`defineSeries`) of two videos and a draft, in the order of its `videos`. In `examples/index.ts` it is a section with a heading. |
| `short` | [`examples/short`](../../examples/short) | Test fixtures: a series of two videos of one sentence each. The web tests play each one to its end; the second has an `m.MathTex`. |
| `kit-logo` | [`examples/kit-logo`](../../examples/kit-logo) | A series that gives its two videos the theme, the card and the fonts of a kit package. `talk` uses them; `own-logo` gives its own. |
| `equity-formula` | [`examples/equity-formula`](../../examples/equity-formula) | Formulas: `m.MathTex` with `texToColorMap`, `Write`, and `TransformMatchingTex` with a `pathArc`. |
| `project-lexicon` | [`examples/project-lexicon`](../../examples/project-lexicon) | The project lexicon: the kit's Manim names, the project's own words (`aula`, `GB`), a `pronounce` that comes before the lexicon, and a title and a heading with words of the lexicon. The title and the heading are a `say` with `pronounce` (`read` said as "red"); a plain string is the usual form. Refer to [Narration](./narration.md#the-project-lexicon). |
| `bank-funding-and-solvency` | [`examples/bank-funding-and-solvency`](../../examples/bank-funding-and-solvency) | A full video of five chapters. It shows one recurring metaphor (the balance sheet) through a bank run, deposit insurance, the loss order and a court case, and it ends with a recap. It also shows a project guide and a domain check: its [GUIDE.md](../../examples/bank-funding-and-solvency/GUIDE.md) has the bank rules, and each paragraph is ``paragraph`mechanism`({ sources })`` from the project's own [paragraph.ts](../../examples/bank-funding-and-solvency/paragraph.ts), the accounting check (refer to [Kits](./kits.md#add-domain-checks-to-the-paragraph)). |

## What each chapter of the full video shows

| Chapter | Kit components and engine features |
| --- | --- |
| `a-bank-in-two-columns` | `BalanceSheet` and its moves, `Stream` (dots that flow along a pipe), `travel`, `figure`, `padlock`, `ruler`, and the `schematic units` note. |
| `how-a-run-feeds-itself` | A feedback loop: withdrawals drain cash, a fire sale makes a loss, and equity absorbs it. `rope` ties depositors to their deposits with updaters. `actor` is an institution that acts on the picture. |
| `insured-up-to-a-line` | `Slot`: insurance slots with a cap line, and contents that overflow above it. |
| `who-absorbs-the-loss` | `Ladder`: the order of claims. `document` and `erased` show a contract and a written-down claim. |
| `the-contract-and-the-court` | An open question stays open (an undecided slot), and the closing `recap` of the core objects at a readable size. |

The chapters are good models for agents: read the chapter and its storyboard notes together. They follow the rules of the aula method ([RULES.md](../../packages/aula-method/RULES.md)) and, for the bank project, of its guide ([GUIDE.md](../../examples/bank-funding-and-solvency/GUIDE.md)). The other projects give their colours in their storyboard header.
