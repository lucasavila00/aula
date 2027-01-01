# Review: check, then correct or report

repolice is a linter for patterns in the code that a program cannot find. As with each linter, a real finding is corrected, also when no person sees the result.

A cheap agent suspects places of one package. You check each place. Each one ends in one of three ways:

| What you find | What you do |
| --- | --- |
| The suspicion is wrong | Say why: `repolice wrong` |
| It is right, and the correction is small | Correct it in your pull request |
| It is right, and the correction is much work | Report it in an issue, for later: `repolice report` |

You work in your own branch and worktree. The message that sends you here names the package (a folder), its pairs with the numbers of the places to do, and the branch that has the suspicions.

A pair is `<path of the package>/<name of the rule>`. The rule is `repolice/rules/<name of the rule>.md`, and the suspicions are in `repolice/suspicions/<pair>.json`. The first place has the number 1.

**A suspicion says only where to look.** It can be wrong, and its fact too: check the fact first. Code changes only with a proof.

1. Take the suspicions into your worktree. Do not commit this copy: the other role commits it.

   ```sh
   git fetch origin
   git restore --source=origin/<branch> --worktree -- repolice/suspicions
   ```

2. Read the rules, all the places of the package together, and the code around them. One problem often has many places: make one correction for it.

   **Each step costs the same as all your steps before it.** So read only what you need: not the code of `repolice`, not the outcomes of other packages, no history of git. Put searches that do not depend on each other in one command. Run the tests of the packages that you change one time when the correction is ready, and leave the full checks to the push and to CI.
3. **Get the proof first, then change code.**

   | The suspicion is about | The proof | Where it goes |
   | --- | --- | --- |
   | What the program does | A test that fails before the correction. Run it, and see it fail for this reason | It stays in the pull request |
   | What a package has | The list of the callers, from a search | The text of the pull request |

   A test is a proof only when what it expects is written down today: in a doc, in the reference of the API or in another test. A test that expects what you want to change proves nothing.

   **A correction never removes a feature.** These show that it does: you must change what an existing test expects, or a person sees or hears something else, such as another break of a line. Then the suspicion is wrong. When the only correction that you know copies code, report the finding.

4. The suspicion is wrong only when the code does not break the rule. **Never use `wrong` to ignore a real finding.** These are no reasons: the correction is hard, it adds code, or no person sees the result. Then correct it or report it. `why` says what the code does:

   ```sh
   repolice wrong <pair> <place> '<why>'
   ```

5. With a proof, correct the class of the bug, and not only the line. Change the code: delete, move, make private, or give another form. Never change only a text about the code. Change the README after the code, to say what the code is now.
   - A small correction goes in this pull request. The place needs no command: its line is gone.
   - When the correction is complete but the line is still there, use `repolice wrong`. `why` says what the code does now.
   - When the correction is much work, or needs a decision that you cannot make, write an issue. The issue is a report: it says that the finding is real, and nobody must correct it now. Give the place to it, so that it leaves the list:

     ```sh
     repolice report <pair> <place> <number of the issue>
     ```

6. Commit the correction, the tests and the files of `repolice/outcomes/`, and open one pull request for the package. When you corrected nothing, the pull request has only the outcomes.

   Write the text of a pull request or an issue for a person who does not know this code and does not know repolice:

   - The first sentence says what it does, in plain words. An issue says first what it is: a bug (and what a person sees) or a code cleanup (and that the result does not change).
   - Then **Before:** and **Now:**, with one real example, such as the text of the error.
   - At most 15 lines. No list of searches, no number of a place, no name of a rule.

`wrong` and `report` read the code of the last commit. You can use them before or after you commit the correction. Put `why` in single quotes: in double quotes, the shell runs a text between backticks.

At the end, give one or two lines with the pull request. When a suspicion was wrong, say also what in the rule or in `suspect.md` caused it: the run stops until that is corrected. Never give a list of places, and never ask a person to decide about a place.
