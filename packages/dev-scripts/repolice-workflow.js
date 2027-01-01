// The role "suspect" of repolice (repolice-crates/repolice-cli), as a script for the Workflow tool of Claude Code:
// `scriptPath` is this file. It starts one Sonnet agent for each pair to check. An AI with no such tool starts the agents
// itself, as prompts/run.md of repolice-cli says. Commit all changes before it, and change no code before it ends. Then
// commit repolice/suspicions/. To continue a run that stopped, start it again. It does not do the role "review": each agent
// of that role needs its own worktree, and the agent that has the role starts them as prompts/run.md says.
// The functions agent, parallel and log come from the tool. A script of the tool has no files and no Node.
export const meta = {
  name: "repolice",
  description: "Suspect places that break the rules of repolice/rules, in the packages that changed",
  phases: [
    { title: "List", detail: "repolice todo suspect" },
    { title: "Suspect", detail: "one agent for each pair to check", model: "sonnet" },
  ],
};

/** The tool starts at most 1,000 agents in one run. The first one reads the list. */
const MAX_AGENTS = 999;
const AT_THE_SAME_TIME = 3;

/** An object with the properties `properties`. */
const object = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const list = await agent(
  "Run `pnpm -s repolice todo suspect` at the root of the repository. Change nothing. Give each line of its stdout, exactly and in order. If the command fails, give its error, else an empty error.",
  {
    label: "todo",
    phase: "List",
    model: "sonnet",
    schema: object({ lines: { type: "array", items: { type: "string" } }, error: { type: "string" } }),
  },
);
if (list == null) throw new Error("The agent that reads `repolice todo suspect` gave no answer.");
if (list.error !== "") throw new Error(list.error);

const now = list.lines.slice(0, MAX_AGENTS);
log(`${now.length} pairs in this run.`);
if (now.length < list.lines.length)
  log(`${list.lines.length - now.length} pairs are left out: start the script again after it.`);

const waiting = [...now];
let answers = 0;
/** Starts one agent after the other, until no pair waits. */
const work = async () => {
  for (let line = waiting.shift(); line != null; line = waiting.shift()) {
    const [pair, rule, folder] = line.split("  ");
    const answer = await agent(
      `Read repolice-crates/repolice-cli/prompts/suspect.md and do it. Rule: ${rule}. Package: ${folder}. Pair: ${pair}. For the command \`repolice\`, run \`pnpm -s repolice\` at the root of the repository. Give the number that the command prints.`,
      { label: pair, phase: "Suspect", model: "sonnet", schema: object({ suspicions: { type: "integer" } }) },
    );
    if (answer != null) answers += 1;
  }
};
await parallel(Array.from({ length: AT_THE_SAME_TIME }, () => work));
log(`${answers} pairs checked, ${now.length - answers} with no answer. Next: commit repolice/suspicions/.`);
