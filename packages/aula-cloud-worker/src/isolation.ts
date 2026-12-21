/** The headers of a cross-origin isolated page (isolation-headers of aula's engine). The Worker
 * sets them on its responses. scripts/build.ts writes them for the files of the web app. */
export const ISOLATION = [
  ["Cross-Origin-Opener-Policy", "same-origin"],
  ["Cross-Origin-Embedder-Policy", "require-corp"],
  ["Cross-Origin-Resource-Policy", "same-origin"],
] as const;
