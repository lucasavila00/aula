---
name: repolice-fix
description: Corrects what repolice reports in aula - from a report or a GitHub issue with the label repolice to a pull request that is ready. Use it each time that you correct a repolice report, also when a person only gives the issue, for example "/repolice-fix 4342". To find problems, use the skill repolice.
argument-hint: "<issue or report>"
---

# Correct a repolice report

The work: $ARGUMENTS

repolice is a linter. A report that is true is corrected, also when no person sees a difference. A report proves the problem and proposes no correction, because the code is difficult. **Your first idea for the correction is usually wrong**: it keeps the old code and adds a list, a limit or a branch. You cannot see this in your own work. So you decide nothing about your own correction: another agent checks it, and its answer goes to the pull request as it is.

## 1. Write the sentence, and no code

Read each place of the report, and its callers, at the newest `main`. Then write in the issue, for each report:

| Part | What it says |
| --- | --- |
| **The sentence** | What the code does after the correction, for every input of this kind, in one sentence. For two copies: what the one place gives for the input of the report |
| **What goes away** | Each function, list, limit and branch that is deleted, with its file and line |
| **What a person loses** | Each thing that aula does today and does not do after the correction, or "nothing" |

- The sentence is for all inputs of the kind, not only for the input of the report.
- When aula cannot know the answer, the sentence is "aula asks the author" ([ADR 60](../../../docs/adr/60-the-author-picks-the-words.md)). That the question comes often is no reason against it.
- When no sentence without a special case is possible, the correction deletes the rule ([ADR 84](../../../docs/adr/84-a-rule-has-no-exceptions.md)).
- For two copies, one place stays and the other goes away. The result that stays is the one that a doc, a test or Manim gives. When none of them gives it, say this in the first line of the pull request.
- When you think that the report is wrong, you do not correct code and you do not close it. A wrong report is a defect of the rule of repolice: say it to the owner in one line, with the input that shows it.

## 2. Write the code

- The code does the sentence, with the mechanism that the other rules of the same kind use.
- When a difficult input comes up, do not add a case. Go back to part 1 and write the sentence again.
- One pull request has one subject. It stays a draft.
- A pull request that changes code does not change a file of `repolice/rules/`.

## 3. The check

After the push, start one new agent. Give it only this text, with the three parts in `<>`:

> Change no file. Read `repolice/rules/a-rule-has-no-special-case.md` and `repolice/rules/<the rule that the report names>.md`, then the complete diff of `<commit>` against `main`, and the code around each change. Do not read the pull request, the issue, the commit messages or a chat. Give each place that breaks one of the two rules, in the lines of the diff or in the code that it keeps for the same thing: the file and line, the two inputs with their results, and the answers to the questions of the rule. Give also each comment and doc that is not true for the code. With no place, say "no place". Do not say if a place is reasonable, and propose nothing. Then write your complete answer, with the commit, as a comment on the pull request `<number>`.

Tell it nothing more: your reasons would convince it.

| Its answer | What you do |
| --- | --- |
| No place | The pull request can be ready |
| A place | The pull request stays a draft. Correct the code, push, and start the check again for the new commit |
| A place that you think is right | You do not decide that, and you do not write the sentence again to make it fit. It is a defect of the rule of repolice: say it to the owner in one line. The pull request stays a draft |
| A place that the owner asked for | Write the owner's words, and where the owner said them, in a comment under the place. Only words about this input count |

Start the check one time for each commit. Delete no answer of a check.

## 4. Tell the owner

In some short lines: the sentence, what goes away, what a person loses, and each special case that stays with the owner's words for it. repolice closes its report when its next check finds that the code is correct. You close no report.
