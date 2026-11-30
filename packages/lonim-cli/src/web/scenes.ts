// The scene processes of `lonim web` (web/child.ts): one per project, and one that lists the
// projects. The server reaches them through one RunnerLike. Node keeps every module it
// imports, so after a change the server stops each process that imported a changed file, once
// its requests end; the next request starts a new process, which imports everything again.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { RunnerLike, SceneProcessLike, ScenesCapability } from "../capabilities.ts";
import { Parsers } from "../parsers.ts";
import { Problems } from "../problems.ts";
import { pickProject, type Project } from "../project.ts";
import type { SceneRequest, SceneResult } from "./protocol.ts";

/** The key of the process that lists the projects. */
export const LIST = "";

/** The plain data of a project: no scenes, so it crosses the process boundary. */
const plain = (p: Project): Project => ({
  file: p.file,
  folder: p.folder,
  slug: p.slug,
  title: p.title,
  article: p.article,
  storyboard: p.storyboard,
  scenes: p.scenes,
  names: p.names,
  output: p.output,
});

/** Runs `request` on `runner`, in a scene process; a throw is an "error" result. */
export async function answer(runner: Promise<RunnerLike>, request: SceneRequest): Promise<SceneResult> {
  try {
    const ready = await runner;
    if (request.kind === "projects") return { kind: "projects", projects: (await ready.projects()).map(plain) };
    const project = pickProject(await ready.projects(), request.slug);
    if (request.kind === "chapterText") {
      const result = await ready.chapterText(project, request.index);
      return { kind: "chapterText", ok: result.ok, diagnostics: result.diagnostics, text: result.text };
    }
    const result = await ready.buildChapter(project, request.index, request.metaJson, request.options);
    return { kind: "buildChapter", ok: result.ok, diagnostics: result.diagnostics, frames: result.frames };
  } catch (e) {
    if (e instanceof Problems) return { kind: "error", message: e.message, diagnostics: e.diagnostics };
    return { kind: "error", message: e instanceof Error ? e.message : String(e) };
  }
}

/** The error a result carries. */
const thrown = (result: SceneResult): Error => {
  if (result.kind !== "error") return new Error(`a scene process answered ${result.kind}`);
  return result.diagnostics ? new Problems(result.diagnostics) : new Error(result.message);
};

/** The scene processes and the runner over them. */
export interface Scenes {
  runner: RunnerLike;
  /** Files changed (null: any file). Stops each process that imported one of them, once its
   * requests end; the keys of those processes (project slugs, and LIST). */
  change(files: readonly string[] | null): Set<string>;
  /** The folders of the modules that the processes imported. */
  folders(): string[];
  close(): void;
}

/** A request without its id. */
type Body = SceneRequest extends infer R ? (R extends SceneRequest ? Omit<R, "id"> : never) : never;

interface Entry {
  process: SceneProcessLike;
  pending: Map<number, (result: SceneResult) => void>;
  /** The modules of its last answer; empty until it answers. */
  modules: string[];
  /** True once a change stopped it: it ends after its requests. */
  retired: boolean;
}

/** `answered` runs after each answer: the module list may have grown. */
export function scenes(capabilities: Capabilities<ScenesCapability>, answered: () => void): Scenes {
  const live = new Map<string, Entry>();
  /** The modules of each key's last answer, also while its next process starts. */
  const imported = new Map<string, string[]>();
  let ids = 0;

  const start = (key: string): Entry => {
    const entry: Entry = { process: capabilities.scenes(), pending: new Map(), modules: [], retired: false };
    const end = (result: SceneResult): void => {
      for (const resolve of entry.pending.values()) resolve(result);
      entry.pending.clear();
    };
    entry.process.onMessage((message) => {
      const parsed = Parsers.SceneAnswer.safeParse(message);
      if (!parsed.success) {
        end({ kind: "error", message: "a scene process sent a message that is not an answer" });
        entry.process.kill();
        return;
      }
      const { id, result, modules } = parsed.data;
      entry.modules = modules;
      imported.set(key, modules);
      const resolve = entry.pending.get(id);
      entry.pending.delete(id);
      resolve?.(result);
      if (entry.retired && entry.pending.size === 0) entry.process.kill();
      answered();
    });
    entry.process.onExit(() => {
      end({ kind: "error", message: "the scene process stopped" });
      if (live.get(key) === entry) live.delete(key);
    });
    live.set(key, entry);
    return entry;
  };

  const request = (key: string, body: Body): Promise<SceneResult> => {
    const entry = live.get(key) ?? start(key);
    ids += 1;
    const id = ids;
    return new Promise((resolve) => {
      entry.pending.set(id, resolve);
      entry.process.send({ ...body, id });
    });
  };

  const retire = (entry: Entry): void => {
    entry.retired = true;
    if (entry.pending.size === 0) entry.process.kill();
  };

  return {
    runner: {
      projects: async () => {
        const result = await request(LIST, { kind: "projects" });
        if (result.kind === "projects") return result.projects;
        throw thrown(result);
      },
      // The guard's; `lonim web` does not compare revisions.
      projectsAt: () => Promise.reject(new Error("lonim web reads only the projects of its workspace")),
      chapterText: async (project, index) => {
        const result = await request(project.slug, { kind: "chapterText", slug: project.slug, index });
        if (result.kind === "chapterText") return result;
        throw thrown(result);
      },
      buildChapter: async (project, index, metaJson, options) => {
        const body = { kind: "buildChapter", slug: project.slug, index, metaJson, options } as const;
        const result = await request(project.slug, body);
        if (result.kind === "buildChapter") return result;
        throw thrown(result);
      },
    },
    change: (files) => {
      const changed = files === null ? null : new Set(files);
      const stopped = new Set<string>();
      for (const [key, entry] of live) {
        // A process that has not answered yet may have read the old files.
        if (changed !== null && entry.modules.length > 0 && !entry.modules.some((file) => changed.has(file))) continue;
        live.delete(key);
        retire(entry);
        stopped.add(key);
      }
      return stopped;
    },
    folders: () => [...new Set([...imported.values()].flat().map((file) => path.dirname(file)))].toSorted(),
    close: () => {
      for (const entry of live.values()) retire(entry);
      live.clear();
    },
  };
}
