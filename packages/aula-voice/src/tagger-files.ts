// The files of the Brazilian Portuguese tagger (#1638): the weights and the labels of spaCy's
// `pt_core_news_sm` 3.8.0 (CC BY-SA 4.0), written by crates/aula-voice-g2p/tools/export_tagger.py,
// and their license files. The asset host serves each file at `<sha256>/<file>`, and LICENSE,
// LICENSES_SOURCES and NOTICE also beside the weights and the labels. No package has them: the
// engine loads them on its first pt-BR tags (`initTaggerPt` of aula-engine).

import { type AssetFile, assetPath, assetUrl } from "./assets.ts";
import type { PinnedFile } from "./voices.ts";

/** The host of the files of the Brazilian Portuguese tagger: the asset host. */
export const TAGGER_PT_HOST = "https://aula.lucasavila.com/aula-models/spacy/pt_core_news_sm-3.8.0/";

/** `file` on the host, kept in the asset cache as `<sha256>/<file>`. */
const pinned = (file: AssetFile): PinnedFile => ({
  ...file,
  path: assetPath(file),
  url: assetUrl(TAGGER_PT_HOST, file),
});

/** The pinned files of the Brazilian Portuguese tagger: the weights and the labels that the engine
 * reads, and the license files that a site copies with them. */
export const TAGGER_PT_FILES = {
  weights: pinned({
    path: "tagger_pt.bin",
    bytes: 6476056,
    sha256: "b98f34ac3628d66a9079f7c01032907b4b3f4690fa12bbb70d60f87f67299528",
  }),
  labels: pinned({
    path: "labels_pt.txt",
    bytes: 30448,
    sha256: "7dcbb1d034ec9782c9d8bbb387ed7cd43134cb8457e774410ba0cd6fbf45ed30",
  }),
  license: pinned({
    path: "LICENSE",
    bytes: 20138,
    sha256: "3b2890eacd851373001c4a14623458e3adaf1b1967939aa9c38a318e28d61c00",
  }),
  sources: pinned({
    path: "LICENSES_SOURCES",
    bytes: 33559,
    sha256: "82336ba25d09650b7eace42bf0da2ee7376f61f2e6470fc5a0abb9b41e14e801",
  }),
  notice: pinned({
    path: "NOTICE",
    bytes: 630,
    sha256: "7014b5fb5ed8111a0b09568e7c38e5f40706f282ffda0652bc0896b760437cf4",
  }),
} as const;
