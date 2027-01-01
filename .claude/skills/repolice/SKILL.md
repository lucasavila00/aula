---
name: repolice
description: Does one role of repolice, the linter whose rules are free-form text (repolice/rules). Use it when a person asks for repolice, for example "/repolice suspect" or "/repolice review".
argument-hint: "suspect|review [model, max agents, packages]"
---

Run `pnpm -s repolice prompt run` at the root of the repository, and do what it prints. The arguments of the person: $ARGUMENTS

The first word is the role. The rest can change the model of the agents, the largest number of agents at the same time and the packages: the prompt says how.
