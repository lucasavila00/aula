# ADR 12: The docs for people are the website, and the docs for agents are Markdown

## Context

aula has two readers. The person asks an AI agent for a video, watches it and asks for changes, and never touches code. The agent makes the video: it needs the rules, the commands and the gotchas.

The person works in one of two ways. With a local agent, the person gets an address of `aula web` on their computer. In Claude chat or a cloud session, the person gets an MP4 file with captions, from `aula export`.

## Decision

- **The docs for people** are the public website (`packages/aula-homepage`: the homepage and some short pages) and `README.md`. They are plain, friendly and short. A text that tells how to watch or share names both ways, and no text says that aula needs a local agent.
- **The docs for agents** are Markdown in the repository: `docs/agents/`, the `METHOD.md`, `RULES.md`, `REVIEW.md` and skills of `packages/aula-method`, and the help of the CLI. They have rules, commands and gotchas, in STE100. They have no history and no reasons, and they do not repeat the code or `--help`.
- **Each fact is in one place.** Other texts link to it. The history is in git, and a decision is in an ADR.

## Rejected options

- **Markdown docs for people in `docs/humans/`.** The person reads a website, not a repository (#1630).
- **Long docs for agents.** An agent reads them in each task, so each sentence that is not a rule, a command or a gotcha has a cost (#1626).

## Consequences

- A new text for the person goes on the website. A new rule for the agent goes in the Markdown file that has its subject.
- A change of how the person watches or shares changes both sets of docs.
