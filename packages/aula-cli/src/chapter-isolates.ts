// The work on the chapters of a command in other isolates, at the same time (ADR 02). The first isolate of the run loads
// the repository, and has what counts over chapters: their order, the findings of a video, the output and the requests.
// `chapterIsolates` gives each step (`ChapterWork`) to an isolate that waits, and `serveChapters` does it there: that
// isolate loads the same videos from the files of the bundle, which are on the disk.

import { resolveChapters, type ResolvedVideo } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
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
import { thumbnailModule } from "aula-project";
import { type ChapterWork, chapterWork } from "aula-video";
import type { NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/program";

import type { IsolatesCapability, RepositoryModulesCapability } from "./capabilities.ts";
import { type BuiltRepository, loadCopy, type RepositoryCopy } from "./repository-load.ts";

/** The videos that an isolate loads before its first step. */
export interface ChapterStart {
  repository: RepositoryCopy;
  /** The videos of the command, in their order. */
  videos: readonly string[];
  /** The chapters (from 1) whose modules load: all when null. */
  only: readonly number[] | null | undefined;
  /** True when the command loads the modules of the thumbnails too: a formula that a module makes when it loads counts
   * for each video. */
  thumbnails: boolean;
}

/** A call of one step of `ChapterWork`. */
export interface ChapterCall {
  step: keyof ChapterWork;
  args: readonly unknown[];
}

/** What a step gives in an isolate, or its errors. `last` is true when the step stopped the engine of the isolate: a new
 * isolate does the next step. */
export interface ChapterAnswer {
  value: Either<Diagnostic[], unknown>;
  last: boolean;
}

export interface ChapterPrint {
  /** Prints what the code of the chapters wrote (`console`) since the last call, in the order of the videos, of the
   * steps and of the chapters. */
  print(): void;
}

/** The steps of the chapters in the isolates of the run. The dispose prints too: after an error. */
interface ChapterIsolates extends ChapterWork, ChapterPrint, Disposable {}

/** The steps, in the order of a check. */
const STEPS: readonly (keyof ChapterWork)[] = ["read", "order", "time", "draw"];

/** The work on the chapters `only` (all when null) of the videos of `built`, in other isolates. The steps of one chapter
 * follow each other: a second isolate for the same chapter takes more time to start than it saves. */
export function chapterIsolates(
  capabilities: Capabilities<IsolatesCapability | LogCapability>,
  built: Pick<BuiltRepository, "copy" | "ids">,
  only: readonly number[] | null | undefined,
  thumbnails: boolean,
): ChapterIsolates {
  const run = capabilities.isolates({ repository: built.copy, videos: built.ids, only, thumbnails });
  const written: { place: readonly number[]; message: boolean; text: string }[] = [];
  const print = (): void => {
    const inPlace = written.splice(0).toSorted((a, b) => {
      const at = a.place.findIndex((part, i) => part !== b.place[i]);
      return at < 0 ? 0 : (a.place[at] ?? 0) - (b.place[at] ?? 0);
    });
    for (const { message, text } of inPlace) {
      if (message) capabilities.log.err(text.replace(/\n$/, ""));
      else capabilities.log.write(text);
    }
  };
  /** Does `call` after the end of the step `before`. */
  const after = async (before: Promise<unknown> | null | undefined, call: ChapterCall) => {
    if (before != null) await settled(before);
    return await run(call);
  };
  /** The last step of each chapter. */
  const last = new Map<string, Promise<unknown>>();
  const step =
    <K extends keyof ChapterWork>(name: K) =>
    async (...args: Parameters<ChapterWork[K]>): Promise<Awaited<ReturnType<ChapterWork[K]>>> => {
      const [video, chapter] = args;
      const key = `${video}:${String(chapter)}`;
      const answer = after(last.get(key), { step: name, args });
      last.set(key, answer);
      const { value, printed } = await answer;
      const place = [built.ids.indexOf(video), STEPS.indexOf(name), chapter];
      written.push(...printed.map((one) => ({ place, ...one })));
      if (value._tag === "Left") throw new Problems(value.left);
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `serveChapters` calls the step of this name
      return value.right as Awaited<ReturnType<ChapterWork[K]>>;
    };
  return {
    read: step("read"),
    order: step("order"),
    time: step("time"),
    draw: step("draw"),
    print,
    [Symbol.dispose]: print,
  };
}

/** The steps of `chapterIsolates` in one isolate: it loads the videos of `start`, and gives the function that does a
 * step. The caller has an aula run open (`videoRun`). */
export async function serveChapters(
  capabilities: Capabilities<
    AssetsCapability | FsCapability | NarratorCapability | RepositoryModulesCapability | RunStorageCapability
  >,
  { repository, videos: ids, only, thumbnails }: ChapterStart,
): Promise<(call: ChapterCall) => Promise<ChapterAnswer>> {
  const { videos, host } = await loadCopy(capabilities, repository);
  const loads = await Promise.all(
    ids.map(async (id): Promise<[string, Either<unknown, ResolvedVideo>]> => {
      const video = videos.find((each) => each.id === id) ?? fault(`no listed video ${id}`);
      return [id, await settled(resolveChapters(video, only))];
    }),
  );
  const loaded = new Map(loads);
  if (thumbnails) {
    await Promise.all(
      loads.map(async ([, video]) => {
        if (video._tag === "Right") await thumbnailModule(capabilities, video.right, host);
      }),
    );
  }
  const projectOf = (id: string): ResolvedVideo => {
    const video = loaded.get(id) ?? fault(`no video ${id}`);
    if (video._tag === "Left") throw video.left;
    return video.right;
  };
  const work = chapterWork(capabilities, projectOf, host);
  const { stop } = getEngine(capabilities);
  return async ({ step, args }) => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `chapterIsolates` gives the arguments of the step
    const made = await settled((work[step] as (...given: readonly unknown[]) => Promise<unknown>)(...args));
    const value: ChapterAnswer["value"] =
      made._tag === "Right" ? made : { _tag: "Left", left: diagnosticsOf(capabilities, made.left, host) };
    return { value, last: stop.error != null };
  };
}
