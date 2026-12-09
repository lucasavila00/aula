// The files module of the `aula web` build: fetches the Node-built `WorkspaceBundle` over
// `GET /bundle.json`, media bytes over `GET /media/<path>`, and change events over
// `GET /changes` (server-sent events). It has no controls: the server's workspace is the one.

import type { BundleResult, FilesLike, FilesModule } from "aula-app";

/** The part of `fetch` this module uses. */
export type Get = (url: string) => Promise<Response>;

/** Opens a server-sent event stream: calls `message` at each event. */
export type Events = (url: string, message: () => void) => void;

const encode = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** The workspace of the `aula web` server that serves the page. */
export function httpFiles(fetch: Get, events: Events): FilesModule {
  const files: FilesLike = {
    bundle: async () => {
      const response = await fetch("/bundle.json");
      if (!response.ok) throw new Error(`/bundle.json: HTTP ${String(response.status)}`);
      const parsed: BundleResult = await response.json();
      return parsed;
    },
    bytes: async (path) => {
      const response = await fetch(`/media/${encode(path)}`);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`/media/${path}: HTTP ${String(response.status)}`);
      return new Uint8Array(await response.arrayBuffer());
    },
    watch: (changed) => {
      events("/changes", changed);
    },
  };
  return { files: () => files };
}
