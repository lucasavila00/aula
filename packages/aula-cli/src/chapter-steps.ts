// The work on the chapters of a command. `chapterWork` asks the program for it, in the first isolate of the run: that
// isolate has the order of the videos and the output. `chapterSteps` does the steps in another isolate (ADR 02).

import { type LazyVideo, resolveChapters, type ResolvedVideo } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type ChapterStep,
  type Diagnostic,
  diagnosticsOf,
  type Either,
  fault,
  getEngine,
  Problems,
  type RunStorageCapability,
  settled,
} from "aula-engine";
import type { LogCapability } from "aula-engine/capability";
import type { FsCapability } from "aula-project/program";
import { chapterStep, type ChapterWork } from "aula-video";

import type {
  ChaptersAnswer,
  ChaptersCapability,
  CommandProjectCapability,
  EnvCapability,
  ProjectCapability,
} from "./capabilities.ts";
import { getCloud } from "./cloud.ts";
import { loadOpenProject } from "./repository-load.ts";

export interface ChapterPrint {
  /** Prints what the code of the chapters wrote (`console`) since the last call, in the order of the videos. */
  print(): void;
}

/** The value of `one`. A Left is thrown. */
function valueOf<T>(one: Either<Diagnostic[], T>): T {
  if (one._tag === "Left") throw new Problems(one.left);
  return one.right;
}

/** The work on the chapters of the videos `ids`. The dispose prints too: after an error. */
export function chapterWork(
  capabilities: Capabilities<ChaptersCapability | EnvCapability | LogCapability | RunStorageCapability>,
  ids: readonly string[],
): ChapterWork & ChapterPrint & Disposable {
  const written: { video: number; printed: ChaptersAnswer<unknown>["printed"] }[] = [];
  const print = (): void => {
    const inOrder = written.splice(0).toSorted((a, b) => a.video - b.video);
    for (const { message, text } of inOrder.flatMap(({ printed }) => printed)) {
      if (message) capabilities.log.err(text.replace(/\n$/, ""));
      else capabilities.log.write(text);
    }
  };
  /** The value and the drawings of `answer`, on the video `id`. */
  const taken = async <T>(id: string, answer: Promise<ChaptersAnswer<T>>) => {
    const { value, drawn, printed } = await answer;
    written.push({ video: ids.indexOf(id), printed });
    return { value: valueOf(value), drawn: drawn.map(valueOf) };
  };
  return {
    check: async (call, working) => {
      const asked = { ...call, cloud: getCloud(capabilities) };
      const { value, drawn } = await taken(call.video, capabilities.chapters.check(asked, working));
      return { ...value, drawn };
    },
    draw: async (call) => (await taken(call.video, capabilities.chapters.draw(call))).drawn,
    print,
    [Symbol.dispose]: print,
  };
}

/** What a step gives in an isolate, or its errors. `last` is true when the step stopped the engine of the isolate: a new
 * isolate does the next step. */
export interface StepAnswer {
  value: Either<Diagnostic[], ReturnType<typeof chapterStep>>;
  last: boolean;
}

/** The function that does a step in this isolate, on the open project. A chapter loads at its first step, with no other
 * one. The caller has an aula run open (`videoRun`). */
export async function chapterSteps(
  capabilities: Capabilities<
    AssetsCapability | CommandProjectCapability | FsCapability | ProjectCapability | RunStorageCapability
  >,
): Promise<(step: ChapterStep) => Promise<StepAnswer>> {
  const { videos, host } = await loadOpenProject(capabilities);
  const loaded = new Map<string, Promise<ResolvedVideo>>();
  const load = (id: string, chapter: number): Promise<ResolvedVideo> => {
    const key = JSON.stringify([id, chapter]);
    const before = loaded.get(key);
    if (before != null) return before;
    const video: LazyVideo = videos.find((each) => each.id === id) ?? fault(`no listed video ${id}`);
    const now = resolveChapters(video, [chapter]);
    loaded.set(key, now);
    return now;
  };
  const { stop } = getEngine(capabilities);
  return async (step) => {
    const made = await settled(
      load(step.video, step.chapter).then((project) => chapterStep(capabilities, project, step, host)),
    );
    const value: StepAnswer["value"] =
      made._tag === "Right" ? made : { _tag: "Left", left: diagnosticsOf(capabilities, made.left, host) };
    return { value, last: stop.error != null };
  };
}
