---
name: repolice-fix
description: Reads the reports of repolice from its MCP server and corrects them in aula, to a pull request that is ready. Use it each time that you read, sort, plan or correct repolice reports, also when a person or another session only asks for a list of them, and when a person only gives an issue, for example "/repolice-fix", "/repolice-fix crates/aula-check" or "/repolice-fix issue 4342". To find new problems, use the skill repolice.
argument-hint: "[user|conflict|later] [package] | report <number> | issue <number>"
---

# Correct the repolice reports

The work: $ARGUMENTS

repolice is a linter. **Each report that is true is corrected, also when no person sees a difference.** You do not choose which ones are worth it: two models checked each report, and the owner wrote the rule because they want each of these places gone. A report proves the problem and proposes no correction, because the code is difficult. **Your first idea for the correction is usually wrong**: it keeps the old code and adds a list, a limit or a branch. You cannot see this in your own work. So you decide nothing about your own correction: another agent checks it, and its answer goes to the pull request as it is.

## 1. Get the reports

The reports are in the MCP server `repolice`, in the tool `reports`. Its repository is `lucasavila00/aula`. When you do not have the tool, say this to the person and stop: do not work from memory or from an old list.

| You want | The call |
| --- | --- |
| How many there are, for each package | `reports` with only the repository |
| All of one level | `level`, with no `package` |
| Those of one package | `package`, and `level` when you want only one |
| The next part | the same call with `page`. Read each part: the answer says how many there are |
| One report by its number | no call does this. Read the package, or the levels one after the other, until you find the `id` |

With no argument: the level `user`, then `conflict`, then `later`. **A level is only the order of the work.** A report of the level `later` is corrected too, and a level that is too high does not make the report wrong.

`outdated: true` says that the code or the rule changed after the last review. `why` is newer than `fact`, and both can name old lines. So read the code of the newest `main` before you say anything of a report.

The parts are large. Let one subagent read them, and give it this text, with the two parts in `<>`:

> Change no file. Read `repolice/rules/<each rule of the reports>.md` first, then the reports `<the call>`, each part, and the code of each one at the newest `main`. Put the reports with one cause together. Give for each cause: the numbers of the reports, the file and line, and what the code does, in one sentence. Each number is in your answer one time. Do not say if a report is important, harmless, rare or reasonable, and leave none out. When the code does not do what a report says, give the input and the result that show it.

Then each report is one of these, and nothing else:

| The report | What you do |
| --- | --- |
| The code does what it says | Correct it: part 2 |
| The place is gone | Nothing. The next check of repolice closes it |
| The code does not do what it says | Say it to the owner in one line, with the input that shows it. Write no code |

These are no reasons to leave a report out: nobody is hurt, it is rare, a comment or a test explains it, the other answer would be worse, the correction is large. When you write one of these words, you are doing the thing that the rule forbids.

Tell the owner the number of each of the three, with a sum that is the number of the reports. Ask nothing that this skill answers. Each cause is one pull request, and a subagent of its own does it.

## 2. Write the sentence, and no code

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

## 3. Write the code

- The code does the sentence, with the mechanism that the other rules of the same kind use.
- When a difficult input comes up, do not add a case. Go back to part 2 and write the sentence again.
- One pull request has one subject. It stays a draft.
- A pull request that changes code does not change a file of `repolice/rules/`.

## 4. The check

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

## 5. Tell the owner

In some short lines: the sentence, what goes away, what a person loses, and each special case that stays with the owner's words for it.

Nothing closes a report directly. After the merge, the next push to repolice (the skill repolice, `push`) makes a new check, and this check closes the report when the code is correct.

The tool also speaks of `<package>/repolice-judgements.md`, a file that says why the code is right as it is. You write in it only when the owner said, about this input, that the code stays. Write the owner's words. Your own reason is never a judgement.
