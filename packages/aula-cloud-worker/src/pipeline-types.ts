// The data types of the pipelines of aula-cloud (docs/contracts/stored-data.md). A pipeline is a
// list of steps. Every type here is generic over the steps: a step is one entry of `StepTypes` and
// one name in a plan of `PLANS`. No other type names a step, so a new step (for example `mp4`, the
// MP4 of each video) is one entry and one name:
//
//   interface StepTypes {
//     …
//     mp4: { readonly input: NarrationResult; readonly result: Mp4Result };
//   }
//   const PLANS = { build: ["site", "narration", "mp4"] } as const …;
//
// Each union is tagged with `_tag`. A step reads the result of the step before it in its plan; the
// first step of a plan reads the input of the pipeline. `CheckPlan` makes a plan whose steps do not
// chain a type error.

import type { BuildBuilt, HostData, NarratorPick } from "aula-cloud-core";

// ---------------------------------------------------------------------------------------------------
// The instances: the steps of aula-cloud and their records.

/** The input of a pipeline: the commit that it builds. */
interface CommitInput {
  readonly repository: string;
  readonly branch: string;
  readonly commit: string;
}

/** The result of the step `site`: the site that `aula site` made, with no audio. */
interface SiteResult {
  /** `<site id>`. */
  readonly site: string;
  /** The ids of the videos of the site. */
  readonly videos: readonly string[];
  /** `cloud`: aula.json sets `cloud`, so only a cloud voice can start a video. `any`: any voice. */
  readonly initialVoice: "cloud" | "any";
  /** What the step `narration` reads from the metadata file: the aula version, the videos and the
   * cue keys. */
  readonly script: Pick<BuildBuilt, "aula" | "videos" | "cues">;
}

/** The result of the step `narration`: the narrators of each video, with their cues in R2. */
interface NarrationResult {
  /** The narrator pick of each video, by video id. */
  readonly narrators: Readonly<Record<string, NarratorPick>>;
  /** The voices that have cues: their names and descriptions stay even when the install no longer
   * offers a voice. */
  readonly preparedVoices: HostData["narration"]["narrators"];
}

/** Each step: the record that it reads and the record that it writes. */
interface StepTypes {
  readonly site: { readonly input: CommitInput; readonly result: SiteResult };
  readonly narration: { readonly input: SiteResult; readonly result: NarrationResult };
}

/** Each kind of pipeline, and its steps in order. */
const PLANS = definePlans({
  build: ["site", "narration"],
} as const);

/** The input of each kind of pipeline. */
export interface KindInputs {
  readonly build: CommitInput;
}

// ---------------------------------------------------------------------------------------------------
// The generic types. Nothing below names a step or a kind.

/** The name of a step. */
export type StepName = keyof StepTypes;
/** The record that the step `N` reads. */
export type StepInput<N extends StepName> = StepTypes[N]["input"];
/** The record that the step `N` writes when it passes. */
type StepOutput<N extends StepName> = StepTypes[N]["result"];

/** The kind of a pipeline. */
export type PipelineKind = keyof typeof PLANS;
/** The steps of the kind `K`, in order. */
type Plan<K extends PipelineKind> = (typeof PLANS)[K];
/** The name of a step of the kind `K`. */
type StepOf<K extends PipelineKind> = Plan<K>[number];

/** `P` when each step reads the result of the step before it; `never` when one does not. */
type CheckPlan<P extends readonly StepName[]> = P extends readonly [
  infer First extends StepName,
  infer Second extends StepName,
  ...infer Rest extends readonly StepName[],
]
  ? StepOutput<First> extends StepInput<Second>
    ? [CheckPlan<readonly [Second, ...Rest]>] extends [never]
      ? never
      : P
    : never
  : P;

/** The plans, unchanged: a plan whose steps do not chain is a type error here. */
function definePlans<const T extends Record<keyof KindInputs, readonly [StepName, ...StepName[]]>>(
  plans: T & { readonly [K in keyof KindInputs]: KindInputs[K] extends StepInput<T[K][0]> ? CheckPlan<T[K]> : never },
): T {
  return plans;
}

/** Why a pipeline or a step ended with no result. */
export type Failure =
  /** The video or the repository is wrong: a new commit fixes it. */
  | { readonly _tag: "failed"; readonly error: string }
  /** The install stopped it (a deploy, a deadline): a retry runs it again. */
  | { readonly _tag: "stopped"; readonly error: string };

/** Why a pipeline did not start. Only a pipeline is refused, never a step. */
interface Refusal {
  /** Over `buildsPerPersonPerHour`: the error says when the person can push again. */
  readonly _tag: "refused";
  readonly error: string;
}

/** The end of the step `N`: its result, or why it has none. */
export type StepOutcome<N extends StepName> = { readonly _tag: "passed"; readonly result: StepOutput<N> } | Failure;

/** pipelines/<pipeline id>/steps/<step>.json: the end of one step of one pipeline. Written one time. */
export type StepFile = {
  readonly [N in StepName]: {
    readonly step: N;
    readonly outcome: StepOutcome<N>;
    /** How long the step ran, in milliseconds; null for a step that a pipeline copied. */
    readonly ms: number | null | undefined;
    /** `<pipeline id>` of the pipeline whose result this step reuses (a retry or a publish of the same
     * tree); null when this pipeline ran the step. */
    readonly copiedFrom: string | null | undefined;
  };
}[StepName];

/** The results of every step of the kind `K`, by step name. */
type PlanResults<K extends PipelineKind> = { readonly [N in StepOf<K>]: StepOutput<N> };

/** pipelines/<pipeline id>.json: the end of a pipeline. Written one time, after its last step. */
export type PipelineFile = {
  readonly [K in PipelineKind]: {
    readonly kind: K;
    readonly outcome:
      | { readonly _tag: "passed"; readonly results: PlanResults<K> }
      /** `step`: the step that failed or stopped; null when no step had started. */
      | (Failure & { readonly step: StepOf<K> | null | undefined })
      | Refusal;
    /** Command timings for the app and MCP. */
    readonly phases: readonly PhaseTime[];
    /** The time of each step that ran, in the order of the plan. */
    readonly times: readonly { readonly step: StepOf<K>; readonly ms: number }[];
  };
}[PipelineKind];

/** The state of a pipeline row in D1 (ADR 39). `accepted`: the app wrote its row, and no run has it.
 * `queued`: its run waits for a slot of `buildsAtOnce`. `running`: it has a slot. The others are
 * ended: they are the tags of `PipelineFile["outcome"]`. */
type PipelineState = "accepted" | "queued" | "running" | PipelineFile["outcome"]["_tag"];

/** The state of a step row in D1. `waiting`: an earlier step did not pass yet. The ended states are
 * the tags of `StepOutcome`. */
type StepState = "waiting" | "running" | StepOutcome<StepName>["_tag"];

/** A row of `pipelines` in D1. */
export interface PipelineRecord {
  readonly id: string;
  readonly kind: PipelineKind;
  readonly repository: string;
  readonly branch: string;
  readonly commit: string;
  /** `<n>` of the pipeline id: 1 for the first pipeline of the input, then one more for each retry. */
  readonly n: number;
  readonly state: PipelineState;
  /** `<site id>` of a passed pipeline: the link of the commit. */
  readonly site: string | null | undefined;
  /** The first line of the error of a pipeline that did not pass. */
  readonly error: string | null | undefined;
  /** The email of the person who pushed or retried; null for a publish. */
  readonly pushed_by: string | null | undefined;
  readonly created_at: string;
  readonly queued_at: string | null | undefined;
  readonly ended_at: string | null | undefined;
  /** `<pipeline id>` that a publish of the same tree copied; null when the pipeline ran. */
  readonly copied_from: string | null | undefined;
}

/** A row of `pipeline_steps` in D1: one for each step of the plan of the pipeline. */
export type StepRecord = {
  readonly [N in StepName]: {
    readonly pipeline: string;
    /** The place of the step in the plan, from 0. */
    readonly position: number;
    readonly step: N;
    readonly state: StepState;
    readonly started_at: string | null | undefined;
    readonly ended_at: string | null | undefined;
    /** The first line of the error of a step that failed or stopped. */
    readonly error: string | null | undefined;
    /** `<pipeline id>` whose step file this step reuses; null when this pipeline ran it. */
    readonly copied_from: string | null | undefined;
  };
}[StepName];

/** The key of the pipeline file of `pipeline` in R2. */
export const pipelineFileKey = (pipeline: string): string => `pipelines/${pipeline}.json`;

/** The key of the step file of `step` of `pipeline` in R2. */
export const stepFileKey = (pipeline: string, step: StepName): string => `pipelines/${pipeline}/steps/${step}.json`;

/** The step rows of a new pipeline of the kind `kind`: each step of its plan, `waiting`. */
export const plannedSteps = (pipeline: string, kind: PipelineKind): readonly StepRecord[] =>
  PLANS[kind].map((step, position) => ({
    pipeline,
    position,
    step,
    state: "waiting",
    started_at: null,
    ended_at: null,
    error: null,
    copied_from: null,
  }));

/** Durations of the commands within a build, shown in list and on the pipeline page. */
export interface PhaseTime {
  readonly step: string;
  readonly ms: number;
}
export type StoredFile = StepFile | PipelineFile;

/** The build view for the app, MCP and the publish command. The script stays with the site step. */
export type BuildView = (
  | (Omit<SiteResult, "script"> & NarrationResult)
  | { readonly state: Failure["_tag"] | Refusal["_tag"]; readonly errors: string }
) & { readonly steps?: readonly PhaseTime[] | null | undefined };

export function buildView(file: PipelineFile): BuildView {
  const { outcome, phases: steps } = file;
  if (outcome._tag !== "passed") return { state: outcome._tag, errors: outcome.error, steps };
  const {
    site: { site, videos, initialVoice },
    narration,
  } = outcome.results;
  return { site, videos, initialVoice, ...narration, steps };
}

/** In-memory result of the Container commands before the site file is stored. */
export type SiteRun = (SiteResult | { readonly errors: string; readonly state: Failure["_tag"] }) & {
  readonly steps?: readonly PhaseTime[] | null | undefined;
};
