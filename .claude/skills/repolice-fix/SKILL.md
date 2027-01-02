---
name: repolice-fix
description: Corrects what repolice reports in aula - from a report or a GitHub issue with the label repolice to a pull request that is ready. Use it each time that you correct a repolice report, also when a person only gives the issue, for example "/repolice-fix 4342". To find problems, use the skill repolice.
argument-hint: "<issue or report>"
---

# Correct a repolice report

The work: $ARGUMENTS

A report proves a problem and proposes no correction, because the code is difficult. **Your first idea for the correction is usually wrong.** It keeps the old code and adds a list, a limit or a branch. Each of these looks reasonable alone, also to you when you review it. So three different agents do the three parts: one writes the rule, one writes the code, and one checks it.

## 1. Read the report

1. Read the places in the code at the newest `main`.
2. Use only the facts: the places, the inputs and their results. A sentence such as "an error for each of them is wrong too" is an opinion, also in an issue. Build nothing on it.
3. Collect what the owner said about the subject, in the owner's words. If there is nothing, write "nothing". Do not guess it.

## 2. Write the rule, and no code

An agent that will not write the code reads each place and its callers. For each report it writes in the issue:

| Part | What it says |
| --- | --- |
| **Same thing?** | Do the two places do the same thing for the person who uses them? If not, say why in one sentence. The correction is then a better name, or nothing |
| **The rule** | One sentence, with no "except", "unless", "only when", "stays" or "skips" |
| **What goes away** | Each function, list, limit and branch that is deleted, with its file and line |
| **What a person sees change** | One sentence, or "nothing" |
| **Not proved** | What the code does not show |

- When aula cannot know the answer, it asks the author ([ADR 60](../../../docs/adr/60-the-author-picks-the-words.md)). That a question comes often is no reason against it: do not write it, and do not count it.
- An exception is in the rule only when the owner said it. Quote the owner beside it.
- When no such sentence is possible, the rule is wrong: delete the rule.

## 3. Write the code

- The brief has the sentence of the rule, the list of what goes away, and the words of the owner. It has no idea of yours about a difficult input.
- The code does the sentence and adds no second mechanism. It uses what the other rules of the same kind use.
- A correction of a rule usually deletes as many lines as it adds. If it adds many more, stop and go back to part 2.
- When a difficult input comes up, do not add a case. Go back to part 2 and write the sentence again.
- Group the reports in small pull requests, each one with one subject.

## 4. Check it with an agent that knows nothing

Before the pull request is ready, start a new agent. Give it only this text, with the two parts in `<>`:

> Read only: change nothing. Read `repolice/rules/a-rule-has-no-special-case.md` and `<the rule of the report>`, then the complete diff of `<commit>` against `main`, and the code around each change. Do not read the pull request, the issue, the commit messages or a chat. Give each place that breaks one of the two rules, in the lines of the diff or in the code that it keeps for the same rule of aula: the file and line, the two inputs with their results, and the answers to the questions of the rule. Give also each comment and doc that is not true for the code. With no place, say "no place". Do not say if a place is reasonable, and propose nothing.

Do not tell it your reasons: they would convince it.

- **It finds a place:** the pull request stays a draft. Correct it with less code, and check again with a new agent.
- **You think that the place is right:** you do not decide that. Write the sentence of the rule again so that it says this, and check again with a new agent.
- **The owner said this special case:** quote the owner in the pull request, beside the place.
- **It finds no place:** write this in the pull request, with the commit that it read.

A pull request that changes code does not change a file of `repolice/rules/`. If a rule of repolice is wrong, that is another pull request.

## 5. Say what you did

Tell the owner in some lines: the rule in its one sentence, what is deleted, what a person sees change, and each special case that stays. Never say "you are right" and then make the rule narrower.

repolice closes its report when a new check finds that the code is correct. You close no report.
