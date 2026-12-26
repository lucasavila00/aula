// The hosts of a run (`Host` of aula-engine): what names the files of the project in the messages, and reads its pictures.

import type { Capabilities } from "@beff/diy";

import { type Host, type RunStorageCapability, stackFrames } from "aula-engine";

import type { ProjectCapability } from "./capabilities.ts";

/** The host of the open project. `exists` says if a path from the folder of `aula.json` is a file. */
export function projectHost(
  capabilities: Capabilities<ProjectCapability | RunStorageCapability>,
  exists: Host["exists"],
): Host {
  return {
    frames: (made) =>
      stackFrames(capabilities, made).map((frame) => {
        const place = capabilities.project.place(frame.file, frame.line, frame.col);
        if (place == null) return frame;
        const [file, line, col] = place;
        return { ...frame, file, line, col };
      }),
    name: (file) => capabilities.project.name(file),
    exists,
    media: (file) => {
      const size = capabilities.project.mediaSize(file);
      return size == null ? null : { size, read: () => capabilities.project.readMedia(file) };
    },
  };
}

/** The host of an error that is not one of a project: it names no file. */
export const noProjectHost = (capabilities: Capabilities<RunStorageCapability>): Host => ({
  frames: (made) => stackFrames(capabilities, made),
  name: () => null,
  exists: () => false,
});
