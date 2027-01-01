# How to use repolice

repolice finds code that breaks the rules in `repolice/rules/`, and corrects it. Agents do all the work.

## 1. Start the search

In Claude Code or OpenCode, type:

```text
/repolice suspect
```

It opens a pull request with the places to check. Do not read the places. Merge the pull request.

## 2. Start the corrections

```text
/repolice prove
```

We recommend a strong model here, such as Opus, because this step changes the code. For step 1, a cheap model is enough, such as DeepSeek Flash.

It opens a pull request for each package that it corrects. Review and merge them.

You can do steps 1 and 2 at the same time. Use a different checkout for each one.

## Give instructions

With no instructions, at most three agents work at the same time. Write instructions after the role:

```text
/repolice suspect with DeepSeek V4.1 Flash, max 12 agents
/repolice prove only crates/aula-check
```

## Stop and continue

Stop the agent when you want. To continue, type the same command again in the same checkout.
