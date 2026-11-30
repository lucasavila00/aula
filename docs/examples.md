# Examples

The examples are in [`packages/example-videos`](../packages/example-videos). They use the example kit, [`packages/example-kit`](../packages/example-kit). `pnpm lonim validate` checks all of them in CI.

| Example | Folder | What it shows |
| --- | --- | --- |
| `two-columns-draft` | [`examples/two-columns-draft`](../packages/example-videos/examples/two-columns-draft) | A script with storyboard notes and no animation code: each move is `s.todo`. `lonim web` plays it as an animatic. `lonim build` does not start. |
| `two-columns` | [`examples/two-columns`](../packages/example-videos/examples/two-columns) | The same script, finished: each `todo` is a `show` with its `play`. It is a few seconds of video. The tests of the CLI, the render tool and the web player use it. |
| `equity-formula` | [`examples/equity-formula`](../packages/example-videos/examples/equity-formula) | Formulas: `m.MathTex` with `texToColorMap`, `Write`, and `TransformMatchingTex` with a `pathArc`. |
| `bank-funding-and-solvency` | [`projects/bank-funding-and-solvency`](../packages/example-videos/projects/bank-funding-and-solvency) | A full video of five chapters. It shows one recurring metaphor (the balance sheet) through a bank run, deposit insurance, the loss order and a court case, and it ends with a recap. |

## What each chapter of the full video shows

| Chapter | Kit components and engine features |
| --- | --- |
| `01-a-bank-in-two-columns` | `BalanceSheet` and its moves, `Stream` (dots that flow along a pipe), `travel`, `figure`, `padlock`, `ruler`, and the `schematic units` note. |
| `02-how-a-run-feeds-itself` | A feedback loop: withdrawals drain cash, a fire sale makes a loss, and equity absorbs it. `rope` ties depositors to their deposits with updaters. `actor` is an institution that acts on the picture. |
| `03-insured-up-to-a-line` | `Slot`: insurance slots with a cap line, and contents that overflow above it. |
| `04-who-absorbs-the-loss` | `Ladder`: the order of claims. `document` and `erased` show a contract and a written-down claim. |
| `05-the-contract-and-the-court` | An open question stays open (an undecided slot), and the closing `recap` of the core objects at a readable size. |

The chapter scenes are good models for agents: read the scene and its storyboard notes together. [GUIDE.md](../packages/lonim/GUIDE.md) gives the rules that they follow.

Code from the documentation that has no other home is in [`packages/doc-examples`](../packages/doc-examples). Its tests run it.
