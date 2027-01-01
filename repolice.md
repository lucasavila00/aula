# How to use repolice

repolice is a linter for patterns in the code that no program can find, such as code in the wrong package. Agents read the code and compare it with the rules in `repolice/rules/`.

It is a tool of ours, and it must show only real work:

- **A real problem** is corrected in a pull request. When that is much work, you get an issue: a report, which can wait.
- **A wrong result** is a defect of repolice. The run stops, and you get a pull request that corrects the rule or the prompt.

You start a run and merge the pull requests. You never read a list of results.

## 1. Start the search

In Claude Code or OpenCode, type:

```text
/repolice suspect
```

It opens a pull request with the places to check. Merge it, and do not read the places.

## 2. Start the review

```text
/repolice review
```

It opens a pull request for each package that it corrects. Review and merge them.

We recommend a strong model here, such as Opus, because this step changes the code. For step 1, a cheap model is enough, such as DeepSeek Flash.

You can do steps 1 and 2 at the same time. Use a different checkout for each one. After a pull request that corrects repolice, do step 1 first.

## Give instructions

With no instructions, at most three agents work at the same time. Write instructions after the role:

```text
/repolice suspect with DeepSeek V4.1 Flash, max 12 agents
/repolice review only crates/aula-check
```

## Stop and continue

Stop the agent when you want. To continue, type the same command again in the same checkout.
