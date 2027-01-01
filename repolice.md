# How to start repolice

repolice is a linter for patterns in the code that no program can find, such as code in the wrong package. Only agents use it: they compare the code with the rules in `repolice/rules/`. You send an agent a message that starts a run, and you see only pull requests and GitHub issues.

It must show only real work:

- **A real problem** is corrected in a pull request. When that is much work, you get an issue: a report, which can wait.
- **A wrong result** is a defect of repolice. The run stops, and you get a pull request that corrects the rule or the prompt.

## 1. Start the search

Send this message in Claude Code or OpenCode:

```text
/repolice suspect
```

The agent opens a pull request with data for the next step. Merge it, and do not read it.

## 2. Start the review

Send this message:

```text
/repolice review
```

The agent opens a pull request for each package that it corrects. Review and merge them.

We recommend a strong model here, such as Opus, because this step changes the code. For step 1, a cheap model is enough, such as DeepSeek Flash.

You can do steps 1 and 2 at the same time. Use a different checkout for each one. After a pull request that corrects repolice, do step 1 first.

## Give instructions

With no instructions, at most three agents work at the same time. Write instructions after the role:

```text
/repolice suspect with DeepSeek V4.1 Flash, max 12 agents
/repolice review only crates/aula-check
```

## Stop and continue

Stop the agent when you want. To continue, send the same message again in the same checkout.
