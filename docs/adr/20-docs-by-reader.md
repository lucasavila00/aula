# ADR 20: Each reader has one set of docs

## Context

aula has three readers. The person asks an agent for a video, watches it and asks for changes, and never touches code. The agent makes the video in a project that has aula in `node_modules`, not this repository. The contributor changes aula in this repository.

## Decision

| Reader | Docs | Where |
| --- | --- | --- |
| The person | The website and `README.md`. Plain, friendly and short. | `packages/aula-homepage/docs/`, `README.md` |
| The agent that makes a video | The skills, `METHOD.md`, `RULES.md`, `REVIEW.md` and `reference/`. Rules, commands and gotchas, in STE100. The types: the `.d.ts` and its hover docs give each name, argument and option, and `tsc` finds a wrong one. | `@beff/aula-method`, and the `.d.ts` of each package. npm ships them at the version of the code. |
| The contributor | `AGENTS.md` has the rules. A package or crate README has how to work on that package. A decision is in an ADR. | This repository |

- **Each fact is in one place.** Other texts link to it.
- **A doc keeps only what holds today.** Git has the history.
- **The types are docs for the agent.** A name, an id or an option that the agent writes has a type, so `tsc` finds a wrong one before `aula check` runs. Do not remove a type because no person reads it.
- **The core names no doc file.** A hint, an error or a hover of the core does not know `@beff/aula-method`.
- **The agent docs name no file of this repository.** A link from `@beff/aula-method` goes to a file of the package. A test checks each local link of the packed method.
- **A text that tells how to watch or share names both ways:** the address of `aula web`, and the MP4 of `aula export`.

## Rejected options

- **Agent docs in the repository, linked from the skill by GitHub URLs.** The text is the state of `main`, not of the installed version, and it needs the network.
- **Markdown docs for people in the repository.** The person reads a website, not a repository.
- **All contributor docs in `AGENTS.md`.** Every agent reads it in every task, so a section that only one package needs goes in the README of that package.
