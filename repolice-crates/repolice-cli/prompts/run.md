# Start a run

This text is for you, the AI that starts a run. You need only to start an agent with a prompt and a model.

repolice is a linter. Its rules are free-form text, so a model does the matching. It checks the packages that changed, and the result is a pull request or an issue. It must show only real work. A person sends the message that starts a run, and sees only pull requests and GitHub issues. Never show them a place, a list of results or a command of the program.

The work has two roles. Do the one that you were asked to do. Another AI can do the other role at the same time, in its own checkout: no role waits for the other, and each one commits only its own folder. The README of `repolice-cli` names the model of each role for your AI.

For the command `repolice`, run `pnpm -s repolice` at the root of the repository.

## The arguments

A person starts a run with `/repolice <role> <instructions>`, for example `/repolice suspect use DeepSeek V4.1 Flash and 12 agents`.

- The first word is the role, `suspect` or `review`. With another word or none, name the two roles and stop.
- The rest is free text, and it can be absent. The person can change these things of the run with it, in their own words:

  | What | With no instruction |
  | --- | --- |
  | The model of the agents that you start | The model of the role in the README of `repolice-cli` |
  | The largest number of agents at the same time | The number in the steps of the role |
  | The packages or the rules | All lines of the list |

  An instruction wins over this text. A number can be a part of the name of a model: `DeepSeek V4.1 Flash 1214` is a model, and `max 12` is the number of agents.

- Before you start the first agent, say in one line the model, the largest number of agents and the number of jobs.
- When you cannot do what an instruction says, for example because your tool does not have the model, say so and stop. Never use another model in its place.

## The role "suspect"

1. Commit all changes, and run `repolice todo suspect`. Each line is one job: the pair, the file of the rule and the folder of the package.
2. For each line, start a cheap agent with this message. With no other number in the instructions, start at most three agents at the same time, and start the next one when one ends. A tool that has a script for this step can use the script, when the instructions name no model and no number.

   ```text
   Read repolice-crates/repolice-cli/prompts/suspect.md and do it. Rule: <file of the rule>. Package: <folder of the package>. Pair: <pair>. For the command `repolice`, run `pnpm -s repolice` at the root of the repository. Give the number that the command prints.
   ```

3. Change no code before the last agent ends. The agents share your checkout, and the command writes the files.
4. Commit the files of `repolice/suspicions/`, and open a pull request with them. To continue a run that stopped, start again at step 1.

## The role "review"

1. Take the suspicions from the main branch. When the other role has an open pull request, copy them from its branch, and do not commit the copy:

   ```sh
   git fetch origin
   git restore --source=origin/<branch> --worktree -- repolice/suspicions
   ```

2. Run `repolice todo review`. Each line is one job: the folder of the package, then each pair with the numbers of the places to do. Leave out a package that has an open pull request of this role.
3. For each line, start a strong agent in its own branch and worktree, with this message. With no other number in the instructions, start at most three agents at the same time.

   ```text
   Read repolice-crates/repolice-cli/prompts/review.md and do it. Your work: <the line>. The branch that has the suspicions: <branch>. For the command `repolice`, run `pnpm -s repolice` at the root of your worktree. Give the pull request in one or two lines.
   ```

4. When an agent says that a place is wrong, repolice has a defect. **Stop the run:** start no other agent, and let the agents that work now end. Then correct repolice, and not the place:
   1. Find why the place came out: a sentence of the rule, or a check that `suspect.md` does not have. Look at the other places of the same sentence too.
   2. Make the rule narrower, so that no place of this kind comes out. When most places of a sentence are wrong, or it needs one exception after the other, delete the sentence. When this is so for most sentences, delete the rule. Change `suspect.md` when each rule can have the same problem.
   3. Delete each older entry that says "wrong" from `repolice/outcomes/`. The corrected rules prevent these places. When one still needs its entry, correct the rule for it too.
   4. Open a pull request with these changes, and end the run. Give the person the pull request in one line. After its merge, the next run starts with the role "suspect".
5. Each agent commits the files of `repolice/outcomes/` in its pull request. With no wrong place, you commit nothing. Tell the person in one or two lines which pull requests are ready.
