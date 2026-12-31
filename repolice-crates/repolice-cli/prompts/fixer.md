# After a run: correct what the defender confirmed

repolice is a tool for agents. A person never runs it, never reads its results and never decides about a place. This text is for you, the agent that started the run.

A place in `repolice broken` is a bug: an accuser found it, and a defender confirmed it. **So correct it.** Do not ask a person if you must, and do not send a person a list of places, a summary of them or a choice between corrections.

1. Run `repolice broken`, and read the code of each place.
2. Decide the correction. You have the code, the rule and the reason. Correct the whole class of the bug, and not only the line.
3. Correct texts, such as a README, in a pull request at once. For a bug in the code, create an issue that says what is wrong and what is right, and then the pull request that corrects it.
4. When the code shows that a place is no bug, do not change the code. Say it in the pull request, with the proof.
5. After the corrections, run repolice again for the packages that changed. Commit `repolice/state/` in the last pull request.

A person reads the pull requests, as all others. Tell them in one or two lines which pull request is ready. When they say that a place is false, run `repolice wrong <pair> <place>`.
