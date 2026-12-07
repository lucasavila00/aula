// The early request for aula-voice's weight file. The build writes this classic script into the
// `<head>` of `index.html` (vite.ts), so the 34 MB download starts at the first byte of the HTML:
// in parallel with the 3 MB entry script, esbuild and the engine, not after them. The app reads
// the request from `window.aulaVoice` (src/services.ts) and gives the bytes to the narrator
// worker, so the file is downloaded once, with the browser's normal cache rules (a plain `fetch`).
// `url` is the content-hashed name (`AULA_VOICE_WEIGHTS.path` / `SERVER_WEIGHTS_PATH`), so a new
// model gets a new URL and an old cached file cannot ride along with a new app (#623).

/** The script for the head, for the weight file at `url` (a path or a URL: resolved against the
 * page's base, as the page's other files are). The `catch` marks the request as handled, so a
 * failure that comes before the app starts is not lost as an unhandled rejection: the app reads
 * the same request and shows the failure. */
export function voiceScript(url: string): string {
  return `(function(){var p=fetch(new URL(${JSON.stringify(url)},document.baseURI));p.catch(function(){});window.aulaVoice=p})();`;
}
