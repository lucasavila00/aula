# After a run: correct what the defender confirmed

repolice is a tool for agents. A person never runs it, never reads its results and never decides about a place. This text is for you, the agent that started the run.

A place in `repolice broken` is a bug: an accuser found it, and a defender confirmed it. **So correct it.** Do not send a person a list of places, a summary of them or a choice between corrections.

1. Run `repolice todo`, and take the `fix` lines: each one is a package with a known bug, and the rule that it breaks. `repolice broken` gives the places of each one. Read the code of each place.
2. Decide the correction. You have the code, the rule and the reason. Correct the whole class of the bug, and not only the line.
3. **Change the code, and not a text about the code.** Delete, move, make private, or give another form. A better reason in a README, a wider sentence or a comment corrects nothing: it hides the bug. Change the README after the code, to say what the code is now.
4. Commit the files of `repolice/state/`, also those that say `broken`. A `broken` file in main is a known bug that waits for its correction. It is not an exception to the rule.
5. Choose when to correct. A small correction goes in the same pull request as the files. A larger one can come later in its own pull request, with an issue that says what is wrong and what is right.
6. When the code shows that a place is no bug, change nothing. Say it in the pull request, with the proof.
7. After a correction, run repolice again for the packages that changed, and commit their files.

A person reads the pull requests, as all others. Tell them in one or two lines which pull request is ready. When they say that a place is false, run `repolice wrong <pair> <place>`.
