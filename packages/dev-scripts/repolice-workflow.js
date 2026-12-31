// One run of repolice (repolice-crates/repolice-cli), as a script for the Workflow tool of Claude Code: `scriptPath` is
// this file. It starts one Sonnet agent for each pair to check, and one Opus agent for each accused pair. An AI with no
// such tool starts the agents itself, as prompts/run.md of repolice-cli says. Commit all changes before it, and change no
// code before it ends. Then do what prompts/fixer.md of repolice-cli says. To continue a run that stopped, start it again.
// The functions agent, pipeline and log come from the tool. A script of the tool has no files and no Node.
export const meta = {
  name: "repolice",
  description: "Check the rules of repolice/rules against the packages that changed",
  phases: [
    { title: "List", detail: "repolice todo" },
    { title: "Accuse", detail: "one agent for each pair to check", model: "sonnet" },
    { title: "Defend", detail: "one agent for each accused pair", model: "opus" },
  ],
};

/** The tool starts at most 1,000 agents in one run. The first one reads the list. */
const MAX_AGENTS = 999;
const PROMPTS = "repolice-crates/repolice-cli/prompts";

/** An object with the texts `properties`. */
const texts = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const list = await agent(
  "Run `pnpm -s repolice todo` at the root of the repository. Change nothing. Give each line of its stdout, exactly and in order. If the command fails, give its error, else an empty error.",
  {
    label: "todo",
    phase: "List",
    model: "sonnet",
    schema: texts({ lines: { type: "array", items: { type: "string" } }, error: { type: "string" } }),
  },
);
if (list == null) throw new Error("The agent that reads `repolice todo` gave no answer.");
if (list.error !== "") throw new Error(list.error);

const lines = list.lines.map((line) => {
  const [step, pair, rule, folder] = line.split("  ");
  return { step, pair, rule, folder };
});
// A `fix` line is a known bug: it needs a correction, and no agent of this script.
const pairs = lines.filter(({ step }) => step !== "fix");

// A pair to check can need two agents: the accuser and the defender.
let agents = 0;
const now = pairs.filter(({ step }) => {
  agents += step === "accuse" ? 2 : 1;
  return agents <= MAX_AGENTS;
});
log(`${now.length} pairs in this run. ${lines.length - pairs.length} other pairs have a known bug to correct.`);
if (now.length < pairs.length) log(`${pairs.length - now.length} pairs are left out: start the script again after it.`);

/** Starts the agent of the prompt `prompt`. It gives the state that the command prints. */
const send = async ({ pair, rule, folder }, prompt, phase, model, words) => {
  const answer = await agent(
    `Read ${PROMPTS}/${prompt} and do it. Rule: ${rule}. Package: ${folder}. Pair: ${pair}. For the command \`repolice\`, run \`pnpm -s repolice\` at the root of the repository. Give the word that the command prints.`,
    { label: pair, phase, model, schema: texts({ state: { type: "string", enum: words } }) },
  );
  return answer?.state;
};

const states = await pipeline(
  now,
  (one) => (one.step === "defend" ? "accused" : send(one, "accuser.md", "Accuse", "sonnet", ["ok", "accused"])),
  (state, one) => (state === "accused" ? send(one, "defender.md", "Defend", "opus", ["ok", "broken"]) : state),
);
const count = (state) => states.filter((one) => one === state).length;
const ok = count("ok");
const broken = count("broken");
log(
  `${ok} ok, ${broken} broken, ${now.length - ok - broken} with no answer. Next: correct each broken place, as ${PROMPTS}/fixer.md says.`,
);
