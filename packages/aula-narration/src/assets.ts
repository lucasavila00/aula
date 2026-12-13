// The files that aula loads from a host, not from the site (#956): the narrator's weight file
// and the stems of the music. Each family of files has one host (a base URL), and each host
// serves a file at `<host><sha256>/<file>`. The URL holds the SHA-256, so it never changes, and a
// copy that is kept by its URL cannot be old. The CLI keeps the files in its cache with the same
// layout (`<cache>/<sha256>/<file>`, node.ts), and `aula web` serves them at `SITE_ASSETS`.

import type { NarrationLanguage } from "@beff/aula-core";

/** A pinned file: its name on the host, its size and its SHA-256. */
export interface AssetFile {
  path: string;
  bytes: number;
  sha256: string;
}

/** The path of `file` from its host or its cache folder: `<sha256>/<file>`. */
export const assetPath = (file: AssetFile): string => `${file.sha256}/${file.path}`;

/** The URL of `file` on `host` (a base URL that ends with `/`). */
export const assetUrl = (host: string, file: AssetFile): string => `${host}${assetPath(file)}`;

/** The folder of the hosted files in a site of `aula site --copy-assets` (#958): the page loads
 * each file from `<site>/aula-assets/<sha256>/<file>`, so the site works with no host of aula.
 * `aula web` serves each file from the CLI's cache at the same path. */
export const SITE_ASSETS = "aula-assets/";

/** The base URL of each family of hosted files that the page loads (`assetUrl`). */
export interface Hosts {
  voice: string;
  /** The host of the pt-BR aula-voice weights (#1429), beside the English one. */
  voicePt?: string | null | undefined;
  music: string;
  /** The files of the Phonon voices (#934). */
  phonon: string;
  /** The language of the root of the page, written by `aula site`/`aula web` from its
   * `aula.json` (required there since #1449): declared data, never assumed. The page loads the
   * weights and the text of this language. */
  language: NarrationLanguage;
}

/** The id of the element of the page's HTML that holds its `Hosts` as JSON: `<script
 * id="aula-hosts" type="application/json">`. The build of the page writes it, and `aula site
 * --copy-assets` changes it, so one built page loads the files from the hosts or from the site. */
export const HOSTS_ID = "aula-hosts";
