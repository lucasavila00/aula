// The capabilities of the code of aula in an isolate, and the host of the messages about the project.

import { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type HighlightCapability,
  type Host,
  type RunStorage,
  type RunStorageCapability,
  stackFrames,
  type TexCapability,
  texClientOf,
} from "aula-engine";

import type { IsolateHost, ProjectCapability } from "./host.ts";
import { mathjax } from "./mathjax.ts";

/** What the code of aula uses in an isolate. */
type Own = AssetsCapability | HighlightCapability | ProjectCapability | RunStorageCapability | TexCapability;

/** The bag of an isolate on `host`. The native code gets the hosted files of aula, so the bag has none. */
export function bagOf(host: IsolateHost, runStorage: RunStorage): Capabilities<Own> {
  const capabilities: Capabilities<Own> = Capabilities.create<Own>({
    runStorage,
    assets: {
      wasm: async ({ href }) => host.wasm(href),
      hosted: async ({ name }) => ({ _tag: "Left", left: `the code of a project does not use ${name}` }),
    },
    highlight: host.highlight,
    project: host.project,
    tex: () => texClientOf(capabilities, mathjax()),
  });
  return capabilities;
}

/** The host of the open project: what names its files in the messages, and reads its pictures. */
export function projectHost(capabilities: Capabilities<ProjectCapability | RunStorageCapability>): Host {
  return {
    frames: (made) =>
      stackFrames(capabilities, made).map((frame) => {
        const place = capabilities.project.place(frame.file, frame.line, frame.col);
        if (place == null) return frame;
        const [file, line, col] = place;
        return { ...frame, file, line, col };
      }),
    name: (file) => capabilities.project.name(file),
    exists: (file) => capabilities.project.exists(file),
    media: (file) => {
      const size = capabilities.project.mediaSize(file);
      return size == null ? null : { size, read: () => capabilities.project.readMedia(file) };
    },
    clips: capabilities.project,
    defaultExport: (file) => capabilities.project.defaultExport(file),
  };
}
