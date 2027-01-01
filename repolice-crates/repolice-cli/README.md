# repolice-cli

<!-- cargo-rdme start -->

## What it is

The program `repolice`: a linter. Its rules are free-form text, so a model does the matching, one rule and one package at a
time. It checks the packages that changed, and the result is a pull request or an issue. An example of a rule: the
README of a package says what it refuses, and the code must not do it.

The program knows the words of a repository: git, a workspace, a rule, a package.

**The goal is that it shows only real work:** places where somebody must correct the code. So the work on repolice goes
into the rules and into [`suspect.md`](prompts/suspect.md), and never into a list of results to ignore:

- A real place is corrected. When the correction is much work, an issue reports it, for later. It is real also when no
  person sees a difference in the product.
- A wrong place is a defect of repolice. The run stops, and the rule or the prompt is corrected. A rule that needs one
  exception after the other is made narrower or deleted.

## What it refuses

- **A model.** To start the agents here looks right, but the program calls no model. The agent that starts the run reads
  [`prompts/run.md`](prompts/run.md), and starts one agent for each line of `repolice todo`.
- **A setting for a rule.** A rule says in its own text what it is about.
- **A copy of what git, cargo and pnpm know.** A package is a workspace member, and the hashes are those of git.

## What it exports

It is a program, so it exports no Rust. Only agents, and their scripts, use its commands and read its files. A person sees
only a pull request or an issue of GitHub.

A model can be wrong each time. So a suspicion only says where to look, and the second agent checks it before code
changes. The work has two roles. Two runs can do them at the same time, each one in its own checkout, because each role
writes only its own folder:

| Role | Who | Prompt | Claude | GLM | It writes |
| --- | --- | --- | --- | --- | --- |
| Suspect | A cheap agent for each package and rule | [`suspect.md`](prompts/suspect.md) | Sonnet | GLM 5.3 | `repolice/suspicions/` |
| Review: check, then correct or report | A strong agent for each package | [`review.md`](prompts/review.md) | Opus | GLM 5.4 | `repolice/outcomes/` |

| Command of the role "suspect" | What it does |
| --- | --- |
| `repolice todo suspect` | It lists each pair whose rule or package changed after its last check: the pair, the file of the rule, and the folder of the package |
| `repolice suspect <pair>` | It reads the answer of the agent from stdin, and saves its places in place of those of the last check. It prints the number of places |

| Command of the role "review" | What it does |
| --- | --- |
| `repolice todo review` | It lists each package that has a place with no outcome, when the code and the sentence of the rule are still in the last commit: the folder of the package, then each pair with the numbers of these places |
| `repolice wrong <pair> <place> "<why>"` | It keeps a wrong place out of the list, also a reported one, until repolice is corrected. `why` says what the code does, and what let the place through. The next pull request that corrects repolice deletes the entry |
| `repolice corrected <pair> <place> "<now>"` | It keeps a corrected place out of the list, when its line is still in the code. `now` says what the code does now |
| `repolice report <pair> <place> <issue>` | It gives a real finding to its issue. The place leaves the list, and the correction can come later |

The number of a place is its position in the file of its suspicions, from 1. `wrong`, `corrected` and `report` print how many places of
the pair have no outcome. They also drop each outcome whose code or sentence is gone. Each `todo` deletes the files of its
role for the pairs that do not exist now.

A package with no suspicion is not sure to be correct: no agent found a problem in it.

## What it does not do

| Work | Who does it |
| --- | --- |
| Decide which work is left for a pair, and check an answer | `repolice-core` |
| Check a suspicion, correct the code, and write an issue | The strong agent |

## Use it

`repolice.json` at the root of the repository names the workspaces, and the packages that no rule looks at:

```json
{ "workspaces": ["Cargo.toml", "package.json"], "exclude": ["crates/old"] }
```

A pair is `<path of the package>/<name of the rule>`. The rule `repolice/rules/errors.md` and the package `crates/list`
are the pair `crates/list/errors`. Its files are `repolice/suspicions/crates/list/errors.json` and
`repolice/outcomes/crates/list/errors.json`, and only the program adds to them. All commands read the rules and the
packages of the last commit. The role "suspect" refuses changes with no commit.

The message `/repolice suspect` or `/repolice review` in Claude Code or OpenCode starts a run. Free text
after it is an instruction for the run, such as the model or the number of agents. The agent then reads
[`prompts/run.md`](prompts/run.md).
It needs no script of a tool: each AI that can start an agent with a prompt and a model can run repolice. A tool that has
a script for it can use the script, such as `repolice-workflow.js` for the Workflow tool of Claude Code in aula.

<!-- cargo-rdme end -->
