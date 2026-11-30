// The Node build's files module: the workspace's files over `lonim web`'s routes
// (`GET /files/<path>`, `GET /folders/<path>`), from the server that serves the page. It has
// no controls: the server's workspace is the one.

import type { FilesLike, FilesModule } from "../capabilities.ts";
import { Parsers } from "../parsers.ts";

/** The part of `fetch` this module uses. */
export type Get = (url: string) => Promise<Response>;

const encode = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** The workspace of the `lonim web` server that serves the page. */
export function httpFiles(fetch: Get): FilesModule {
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
  };
  return { files: () => files };
}
