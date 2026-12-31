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

| Command | What it does |
| --- | --- |
| `repolice todo` | It lists all the work: `accuse` (the pair needs an accuser), `defend` (it needs a defender) or `fix` (it has a known bug), then the pair, the file of the rule, and the folder of the package. When the correction is committed, a `fix` line is `accuse` again. It also deletes the files of pairs that do not exist now |
| `repolice accuse <pair>` | It reads the answer of the accuser from stdin, and saves "ok" or "accused". A place of the last check that is still there goes to the defender, also when the accuser does not give it. Only a place that a defender called false does not come back |
| `repolice defend <pair>` | It reads the answer of the defender from stdin, and saves "ok" or "broken" |
| `repolice broken` | It lists the broken places: the pair, the number of the place, its file and line, and the reason |
| `repolice wrong <pair> <place>` | It marks a broken place as false, after a person said it |

The prompts of the two agents are [`accuser.md`](prompts/accuser.md) and [`defender.md`](prompts/defender.md).

The model of each agent depends on the AI that starts the run:

| The AI | Accuser | Defender |
| --- | --- | --- |
| Claude | Sonnet | Opus |
| GLM | GLM 5.3 Flash | GLM 5.4 |

**A broken place is a bug, and the agent that started the run corrects it.** It does not send the places to a person, and
does not ask what to do: [`fixer.md`](prompts/fixer.md).

## What it does not do

| Work | Who does it |
| --- | --- |
| Decide what comes next for a pair, and check an answer | `repolice-core` |
| Correct the code | The agent that reads `repolice broken` |

## Use it

`repolice.json` at the root of the repository names the workspaces, and the packages that no rule looks at:

```json
{ "workspaces": ["Cargo.toml", "package.json"], "exclude": ["crates/old"] }
```

A pair is `<path of the package>/<name of the rule>`. The rule `repolice/rules/errors.md` and the package `crates/list`
are the pair `crates/list/errors`, and its state is in `repolice/state/crates/list/errors.json`. Only the program writes
this file. Commit the rules and the packages before `todo`, `accuse` and `defend`: they use the hashes of the last
commit.

To start a run, the AI reads [`prompts/run.md`](prompts/run.md). It needs no script of a tool: each AI that can start an
agent with a prompt and a model can run repolice. A tool that has a script for it can use the script, such as
`repolice-workflow.js` for the Workflow tool of Claude Code in aula.

<!-- cargo-rdme end -->
