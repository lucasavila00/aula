# Start a run

repolice is a tool for agents. A person never runs it. This text is for you, the AI that starts a run. Each tool of AI can do it: you need only to start an agent with a prompt and a model. A tool that has a script for it can use the script, and the script does the same as this text.

1. Commit all changes. `repolice` reads the hashes of the last commit, and refuses a rule or a package with changes.
2. Run `repolice todo` at the root of the repository. Each line of its answer is one job: `accuse`, `defend` or `fix`, then the pair, the file of the rule and the folder of the package.
3. For each `accuse` line, start an agent with the model of an accuser. For each `defend` line, start one with the model of a defender. The README of `repolice-cli` names the model of each one for your AI. The message of the agent is:

   ```text
   Read repolice-crates/repolice-cli/prompts/accuser.md and do it. Rule: <file of the rule>. Package: <folder of the package>. Pair: <pair>. For the command `repolice`, run `pnpm -s repolice` at the root of the repository. Give the word that the command prints.
   ```

   With `defender.md` for a `defend` line. The agent gives `ok`, `accused` or `broken`.
4. Start at most five agents at the same time, and start the next one when one ends. GLM limits the number of its agents at the same time.
5. Change no code before the last agent ends. An agent changes no file: the command writes the file of the pair.
6. When the last agent ends, run `repolice todo` again. A `fix` line is a known bug: do what [`fixer.md`](fixer.md) says. To continue a run that stopped, start again at step 2.
