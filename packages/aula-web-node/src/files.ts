// The files module of the `aula web` build: the workspace's files over the server's routes
// (`GET /files/<path>`, `GET /folders/<path>`) and its change events (`GET /changes`, server-sent
// events). It has no controls: the server's workspace is the one.

import type { FilesLike, FilesModule } from "aula-app";

/** The part of `fetch` this module uses. */
export type Get = (url: string) => Promise<Response>;

/** Opens a server-sent event stream: calls `message` at each event. */
export type Events = (url: string, message: () => void) => void;

const encode = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** The folder of the `aula web` server that serves the page. */
export function httpFiles(fetch: Get, events: Events): FilesModule {
  const files: FilesLike = {
    name: async () => {
      const response = await fetch("/name");
      if (!response.ok) throw new Error(`/name: HTTP ${String(response.status)}`);
      return response.text();
    },
    read: async (path) => {
      const response = await fetch(`/files/${encode(path)}`);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`/files/${path}: HTTP ${String(response.status)}`);
      return response.text();
    },
    bytes: async (path) => {
      const response = await fetch(`/files/${encode(path)}`);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`/files/${path}: HTTP ${String(response.status)}`);
      return new Uint8Array(await response.arrayBuffer());
    },
    list: async (folder) => {
      const response = await fetch(`/folders/${encode(folder)}`);
      if (response.status === 404) return [];
      if (!response.ok) throw new Error(`/folders/${folder}: HTTP ${String(response.status)}`);
      const names: string[] = await response.json();
      return names;
    },
    watch: (changed) => {
      events("/changes", changed);
    },
  };
  return { files: () => files };
}
