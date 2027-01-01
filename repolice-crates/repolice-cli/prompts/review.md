# Review

repolice is a linter. Its rules are free-form text, so a model does the matching. A cheap model gave places of one package that can break a rule. You check each place, and do what the table says:

| What you find | What you do |
| --- | --- |
| It is real: the code breaks the rule. The correction is small | Correct the code in your pull request |
| It is real, and the correction is much work, or needs a decision that you cannot make | Write an issue, and run `repolice report`. The issue is a report: the correction can come later |
| It is wrong: the code does not break the rule, or the rule asks for something that makes the code no better | **repolice has a defect.** Run `repolice wrong`, and stop: step 5 |

A real place is real also when no person sees a difference in the product, when the correction is hard, or when it adds code. Never use `wrong` for it.

The message that sends you here names the package (a folder), its pairs with the numbers of the places to do, and the branch that has the suspicions. You work in your own branch and worktree.

A pair is `<path of the package>/<name of the rule>`. The rule is `repolice/rules/<name of the rule>.md`, and the suspicions are in `repolice/suspicions/<pair>.json`. The first place has the number 1.

**Each step costs the same as all your steps before it.** So read only what you need: not the code of `repolice`, not the outcomes of other packages, no history of git. Put searches that do not depend on each other in one command. Run the tests of the packages that you change one time, when the correction is ready. Do not run the full checks yourself, such as `pnpm check:static`: the push runs them.

1. Take the suspicions into your worktree. Do not commit this copy: the other role commits it.

   ```sh
   git fetch origin
   git restore --source=origin/<branch> --worktree -- repolice/suspicions
   ```

2. Read the rules, all the places of the package together, and the code around them. One problem can have many places: make one correction for it. The `fact` of a place can be wrong: check it in the code.
3. Before you change code, show that the place is real:

   | The place is about | What shows it | Where it goes |
   | --- | --- | --- |
   | What the program does | A test that fails now, for this reason. What it expects must be written down today: in a doc, in the reference of the API or in another test | It stays in the pull request |
   | What a package has | The list of the files that use the thing, from a search | The text of the pull request |

4. Correct a real place, or report it.
   - Correct the class of the bug, and not only the line. Change the code: delete, move, make private, or give another form. Never change only a text about the code. Then change the README, to say what the code is now.
   - **A correction never removes a feature.** When you must change what an existing test expects, or a person then sees or hears something else that no doc asks for, do not correct the place: report it.
   - To report a place, write the issue, and then run:

     ```sh
     repolice report <pair> <place> <number of the issue>
     ```

   - A corrected place needs no command when its line is gone. When the line is still there, run `repolice wrong <pair> <place> 'Corrected: <what the code does now>'`. This is no defect of repolice, so go on.
5. When a place is wrong, say why:

   ```sh
   repolice wrong <pair> <place> '<what the code does, and which sentence of the rule or of suspect.md let the place through>'
   ```

   Start no other place. Do step 6 for what is complete, and end. Your caller stops the run and corrects repolice.
6. Commit the corrections, the tests and the files of `repolice/outcomes/`, and open one pull request for the package. With no correction, it has only the outcomes.

`wrong` and `report` read the code of the last commit. You can use them before or after you commit the correction. Put the text in single quotes: in double quotes, the shell runs a text between backticks.

## The text of a pull request or an issue

Write it for a person who does not know this code and does not know repolice:

- The first sentence says what it is: a bug, and what a person sees, or a code cleanup, and that the product does not change.
- Then say in one sentence what each package or part is that you name.
- Then **Before:** and **Now:** (in an issue, **Now:** and **Expected:**), with one real example, such as the text of an error.
- At most 15 lines. No list of searches, no number of a place, no name of a rule.

For example: "This is a code cleanup. The videos do not change. `aula-mobject` has the objects of a video. `aula-scene` records what they draw. **Now:** `aula-scene` keeps its recording of a loop in a field of `aula-mobject`. **Expected:** `aula-scene` keeps it itself, and the field is gone."

At the end, give the pull request in one or two lines. When a place was wrong, give also its pair, its number and the sentence that let it through. Never give a list of places, and never ask a person to decide about a place.
