// The files module of the `lonim web` build: the workspace's files over the server's routes
// (`GET /files/<path>`, `GET /folders/<path>`) and its change events (`GET /changes`, server-sent
// events). It has no controls: the server's workspace is the one.

import { type FilesLike, type FilesModule, Parsers } from "lonim-app";

/** The part of `fetch` this module uses. */
export type Get = (url: string) => Promise<Response>;

/** Opens a server-sent event stream: calls `message` with each event's data. */
export type Events = (url: string, message: (data: string) => void) => void;

const encode = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** The workspace of the `lonim web` server that serves the page. */
export function httpFiles(fetch: Get, events: Events): FilesModule {
  const files: FilesLike = {
    read: async (path) => {
      const response = await fetch(`/files/${encode(path)}`);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`/files/${path}: HTTP ${String(response.status)}`);
      return response.text();
    },
    list: async (folder) => {
      const response = await fetch(`/folders/${encode(folder)}`);
      if (response.status === 404) return [];
      if (!response.ok) throw new Error(`/folders/${folder}: HTTP ${String(response.status)}`);
      return Parsers.Folders.parse(await response.json()).folders;
    },
    watch: (changed) => {
      events("/changes", (data) => {
        const event = Parsers.ChangeEvent.safeParse(JSON.parse(data));
        if (event.success) changed(event.data.paths);
      });
    },
  };
  return { files: () => files };
}
