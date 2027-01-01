# Prove and correct

A cheap agent suspects places of one package. You prove each place and correct it, or you close it. You work in your own branch and worktree. The message that sends you here names the package (a folder), its pairs with the numbers of the places to do, and the branch that has the suspicions.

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

   **A correction never removes a feature.** These show that it does: you must change what an existing test expects, or a person sees or hears something else, such as another break of a line. Then close the place. Close it too when the correction copies code.

4. Close the place when it has no proof, and also when the correction is not worth it. It is worth it when one of these is true:

   - A person or an author gets a better result: a clear error, a right output.
   - The code is smaller or simpler after it.

   A correction that adds more code than it deletes, and that no person can see, is not worth it. Do not write an issue for it. `why` says what the code does:

   ```sh
   repolice close <pair> <place> '<why>'
   ```

5. With a proof, correct the class of the bug, and not only the line. Change the code: delete, move, make private, or give another form. Never change only a text about the code. Change the README after the code, to say what the code is now.
   - A small correction goes in this pull request. The place needs no command: its line is gone.
   - When the correction is complete but the line is still there, close the place. `why` says what the code does now.
   - Write an issue only when the program does something wrong for a person, and the correction needs a decision that you cannot make. Give the place to it:

     ```sh
     repolice prove <pair> <place> <number of the issue>
     ```

6. Commit the correction, the tests and the files of `repolice/outcomes/`, and open one pull request for the package. When you closed all the places, the pull request has only the outcomes.

   Write the text of a pull request or an issue for a person who does not know this code and does not know repolice:

   - The first sentence says what it does, in plain words. An issue says first that it is a bug, and what a person sees.
   - Then **Before:** and **Now:**, with one real example, such as the text of the error.
   - At most 15 lines. No list of searches, no number of a place, no name of a rule.

`close` and `prove` read the code of the last commit. You can use them before or after you commit the correction. Put `why` in single quotes: in double quotes, the shell runs a text between backticks.

At the end, give one or two lines with the pull request. Never give a list of places, and never ask a person to decide about a place.
