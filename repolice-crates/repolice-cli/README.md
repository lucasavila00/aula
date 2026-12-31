# repolice-cli

<!-- cargo-rdme start -->

## What it is

The program `repolice`: a review of a repository by agents of AI, one rule and one package at a time. It knows the words of
a repository: git, a workspace, a rule, a package.

## What it refuses

- **An agent.** To start the agents here looks right, but the program has no AI. The AI that starts the run reads
  [`prompts/run.md`](prompts/run.md), and starts one agent for each line of `repolice todo`.
- **A setting for a rule.** A rule says in its own text what it is about.
- **A copy of what git, cargo and pnpm know.** A package is a workspace member, and the hashes are those of git.

## What it exports

It is a program, so it exports no Rust. A script or an agent calls these commands. A person never does.

An agent can be wrong each time. So a suspicion only says where to look, and code changes only with a proof. The work has
two roles. Two AIs can do them at the same time, each one in its own checkout, because each role writes only its own
folder:

| Role | Who | Prompt | Claude | GLM | It writes |
| --- | --- | --- | --- | --- | --- |
| Suspect | A cheap agent for each package and rule | [`suspect.md`](prompts/suspect.md) | Sonnet | GLM 5.3 | `repolice/suspicions/` |
| Prove, and correct | A strong agent for each package | [`prove.md`](prompts/prove.md) | Opus | GLM 5.4 | `repolice/outcomes/` |

| Command of the role "suspect" | What it does |
| --- | --- |
| `repolice todo suspect` | It lists each pair whose rule or package changed after its last check: the pair, the file of the rule, and the folder of the package |
| `repolice suspect <pair>` | It reads the answer of the agent from stdin, and saves its places. It keeps each old place whose code and sentence of the rule are still there. It prints the number of places |

| Command of the role "prove" | What it does |
| --- | --- |
| `repolice todo prove` | It lists each package that has a place with no outcome, when the code and the sentence of the rule are still in the last commit: the folder of the package, then each pair with the numbers of these places |
| `repolice close <pair> <place> "<why>"` | It closes a place, also a proven one. `why` says what the code does |
| `repolice prove <pair> <place> <issue>` | It gives a place to the issue that has its proof |

The number of a place is its position in the file of its suspicions, from 1. `close` and `prove` print how many places of
the pair have no outcome. They also drop each outcome whose code or sentence is gone. Each `todo` deletes the files of its
role for the pairs that do not exist now.

A package with no suspicion is not proven correct: no agent found a problem in it.

## What it does not do

| Work | Who does it |
| --- | --- |
| Decide which work is left for a pair, and check an answer | `repolice-core` |
| Prove a suspicion, correct the code, and write an issue | The strong agent |

## Use it

`repolice.json` at the root of the repository names the workspaces, and the packages that no rule looks at:

```json
{ "workspaces": ["Cargo.toml", "package.json"], "exclude": ["crates/old"] }
```

A pair is `<path of the package>/<name of the rule>`. The rule `repolice/rules/errors.md` and the package `crates/list`
are the pair `crates/list/errors`. Its files are `repolice/suspicions/crates/list/errors.json` and
`repolice/outcomes/crates/list/errors.json`, and only the program writes them. All commands read the rules and the
packages of the last commit. The role "suspect" refuses changes with no commit.

A person starts a run with `/repolice suspect` or `/repolice prove` in Claude Code or OpenCode. Free text after it is an
instruction for the run, such as the model or the number of agents. The AI then reads [`prompts/run.md`](prompts/run.md). It needs no script of a tool: each AI that can start an
agent with a prompt and a model can run repolice. A tool that has a script for it can use the script, such as
`repolice-workflow.js` for the Workflow tool of Claude Code in aula.

<!-- cargo-rdme end -->
