# Fixtures

The fixtures are in [`fixtures`](../../fixtures): the small videos that the tests, the docs and the bench use. Each folder with `index.ts` is one video or one series, and `fixtures/index.ts` lists them all. A new fixture is a new line in its `videos`. Run the commands from the repository root on `fixtures`, the root its `aula.json` declares: `pnpm aula check fixtures` (each fixture that is not a draft; one video with `--video <id>`), `pnpm aula web fixtures`. The `first-video` fixture uses only `m`. The other fixtures use the components of the example kit, [`example-kit`](../../packages/example-kit). The small fixtures use the core timeline items only: `paragraph()`, `say` and `show`. CI runs `pnpm aula check fixtures` (and their sources) and the checks of `pnpm check`: format, typecheck, lint, knip, and the tests. Before you push a new fixture, run `pnpm format`. knip fails on an export that only its own file uses.

| Fixture | Folder | What it shows |
| --- | --- | --- |
| `first-video-draft` | [`fixtures/first-video-draft`](../../fixtures/first-video-draft) | The first fixture of the docs, as a script with storyboard notes and open moves. It uses only `m` and the chapter calls. The folder name has "draft"; it is not `AulaVideo({ draft: true })`. |
| `first-video` | [`fixtures/first-video`](../../fixtures/first-video) | The same script, finished, with only `m`. |
| `two-columns-draft` | [`fixtures/two-columns-draft`](../../fixtures/two-columns-draft) | A script with storyboard notes and no animation code: each move is an open ``` show`note``25%` ```. `aula web` plays it as an animatic. The folder name has "draft"; it is not `AulaVideo({ draft: true })` (refer to [Draft videos](./web.md#draft-videos)). |
| `two-columns` | [`fixtures/two-columns`](../../fixtures/two-columns) | The same script, finished: each `show` has its move function. It is a few seconds of video. |
| `two-columns-short` | [`fixtures/two-columns-short`](../../fixtures/two-columns-short) | A test fixture: the chapter of `two-columns`, with no pauses. The web tests of `aula web` play it to its end and edit it. |
| `series` | [`fixtures/series`](../../fixtures/series) | A series (`AulaSeries`) of two videos and a draft, in the order of its `videos`. In `fixtures/index.ts` it is a section with a heading. |
| `short` | [`fixtures/short`](../../fixtures/short) | Test fixtures: a series of two videos of one sentence each. The web tests play each one to its end; the second has an `m.MathTex`. |
| `kit-logo` | [`fixtures/kit-logo`](../../fixtures/kit-logo) | A series that gives its two videos the part of a theme of a kit package: its card, its font and its font file. `talk` uses them; `own-logo` gives its own card. |
| `equity-formula` | [`fixtures/equity-formula`](../../fixtures/equity-formula) | Formulas: `m.MathTex` with `texToColorMap`, `Write`, and `TransformMatchingTex` with a `pathArc`. |
| `video-lexicon` | [`fixtures/video-lexicon`](../../fixtures/video-lexicon) | The video lexicon: the kit's Manim names, the video's own words (`aula`, `GB`), a `pronounce` that comes before the lexicon, and a title and a heading with words of the lexicon. The title and the heading are a `say` with `pronounce` (`read` said as "red"). Refer to [Narration](./narration.md#the-video-lexicon). |
| `pages` | [`fixtures/pages`](../../fixtures/pages) | A series of three videos with music beds (its own root, like `language-pt-br`): a long video of five chapters, a second video of four chapters and a late short video. The Playwright tests of the pages site (`aula site fixtures/pages`) play it with a fake narrator, and the audio tests measure the long video. It is not in `fixtures/index.ts`. |
| `bank-funding-and-solvency` | [`fixtures/bank-funding-and-solvency`](../../fixtures/bank-funding-and-solvency) | A full video of five chapters. It shows one recurring metaphor (the balance sheet) through a bank run, deposit insurance, the loss order and a court case, and it ends with a recap. It also shows a project guide and a domain check: its [GUIDE.md](../../fixtures/bank-funding-and-solvency/GUIDE.md) has the bank rules, and its theme adds its own rule, the accounting rule of [accounting.ts](../../fixtures/bank-funding-and-solvency/accounting.ts), to the rules of the method (refer to [Kits](./kits.md#editorial-rules)). |

## What each chapter of the full video shows

| Chapter | Kit components and engine features |
| --- | --- |
| `a-bank-in-two-columns` | `BalanceSheet` and its moves, `Stream` (dots that flow along a pipe), `travel`, `figure`, `padlock`, `ruler`, and the `schematic units` note. |
| `how-a-run-feeds-itself` | A feedback loop: withdrawals drain cash, a fire sale makes a loss, and equity absorbs it. `rope` ties depositors to their deposits with updaters. `actor` is an institution that acts on the picture. |
| `insured-up-to-a-line` | `Slot`: insurance slots with a cap line, and contents that overflow above it. |
| `who-absorbs-the-loss` | `Ladder`: the order of claims. `document` and `erased` show a contract and a written-down claim. |
| `the-contract-and-the-court` | An open question stays open (an undecided slot), and the closing `recap` of the core objects at a readable size. |

The chapters are good models for agents: read the chapter and its storyboard notes together. They follow the rules of the aula method ([RULES.md](../../packages/aula-method/RULES.md)) and, for the bank video, of its guide ([GUIDE.md](../../fixtures/bank-funding-and-solvency/GUIDE.md)). The other videos give their colours in their storyboard header.
