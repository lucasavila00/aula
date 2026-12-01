# Examples

The examples are in [`examples/projects/projects`](../../examples/projects/projects): each folder with `index.ts` is one project. `examples/` is a workspace of its own: run the commands there (`cd examples`, then `pnpm aula check two-columns`). The `first-video` examples use only `m`. The other examples use the components of the example kit, [`kit`](../../kit). The small examples use the core rows only: `paragraph()`, `say` and `show`. CI checks each of them with `pnpm aula check` and the checks of `pnpm check`: format, typecheck, lint, knip, and the tests, with the sources check. Before you push a new example, run `pnpm format`. knip fails on an export that only its own file uses.

| Example | Folder | What it shows |
| --- | --- | --- |
| `first-video-draft` | [`examples/projects/first-video-draft`](../../examples/projects/first-video-draft) | The first example of the docs, as a script with storyboard notes and open moves. It uses only `m` and the chapter calls. |
| `first-video` | [`examples/projects/first-video`](../../examples/projects/first-video) | The same script, finished, with only `m`. |
| `two-columns-draft` | [`examples/projects/two-columns-draft`](../../examples/projects/two-columns-draft) | A script with storyboard notes and no animation code: each move is an open ``show`note` ``. `aula web` plays it as an animatic. `aula render` stops on the open moves. |
| `two-columns` | [`examples/projects/two-columns`](../../examples/projects/two-columns) | The same script, finished: each `show` has its move function. It is a few seconds of video. |
| `equity-formula` | [`examples/projects/equity-formula`](../../examples/projects/equity-formula) | Formulas: `m.MathTex` with `texToColorMap`, `Write`, and `TransformMatchingTex` with a `pathArc`. |
| `bank-funding-and-solvency` | [`examples/projects/bank-funding-and-solvency`](../../examples/projects/bank-funding-and-solvency) | A full video of five chapters. It shows one recurring metaphor (the balance sheet) through a bank run, deposit insurance, the loss order and a court case, and it ends with a recap. It also shows a project guide and a domain check: its [GUIDE.md](../../examples/projects/bank-funding-and-solvency/GUIDE.md) has the bank rules, and each paragraph is ``paragraph`mechanism`({ sources })`` from the project's own [paragraph.ts](../../examples/projects/bank-funding-and-solvency/paragraph.ts), the accounting check (refer to [Kits](./kits.md#add-domain-checks-to-the-paragraph)). |

## What each chapter of the full video shows

| Chapter | Kit components and engine features |
| --- | --- |
| `01-a-bank-in-two-columns` | `BalanceSheet` and its moves, `Stream` (dots that flow along a pipe), `travel`, `figure`, `padlock`, `ruler`, and the `schematic units` note. |
| `02-how-a-run-feeds-itself` | A feedback loop: withdrawals drain cash, a fire sale makes a loss, and equity absorbs it. `rope` ties depositors to their deposits with updaters. `actor` is an institution that acts on the picture. |
| `03-insured-up-to-a-line` | `Slot`: insurance slots with a cap line, and contents that overflow above it. |
| `04-who-absorbs-the-loss` | `Ladder`: the order of claims. `document` and `erased` show a contract and a written-down claim. |
| `05-the-contract-and-the-court` | An open question stays open (an undecided slot), and the closing `recap` of the core objects at a readable size. |

The chapters are good models for agents: read the chapter and its storyboard notes together. They follow the rules of the aula method ([RULES.md](../../packages/aula-method/RULES.md)) and, for the bank project, of its guide ([GUIDE.md](../../examples/projects/bank-funding-and-solvency/GUIDE.md)). The other projects give their colours in their storyboard header.
