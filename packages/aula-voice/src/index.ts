// The entry `@beff/aula-voice`: a voice that speaks a text in a web page. The README has an example, and public.ts its types.
//
// scripts/bundle.ts makes dist/ of it: this file, and four files that a page loads by their URL. The name of each one has the hash of
// its content, and the build puts it in place of its constant. The form `new URL(<name>, import.meta.url)` is the one that a bundler
// copies a file for, and a browser with no bundler reads it too.

import { loadFile } from "./load-file.ts";
import { AUDIO_RATE, pageVoice } from "./page-voice.ts";
import type { loadVoice as declared } from "./public.ts";
import { type AudioBrowser, soundOutput } from "./sound-output.ts";

/** The most threads of a voice: with 8, a sentence is only about 10% faster than with 4. */
const MOST_THREADS = 4;

export const loadVoice: typeof declared = async (options) => {
  const script = new URL(AULA_VOICE_WORKER, import.meta.url).href;
  // A browser starts no worker from the script of another origin, for example of a CDN, but a page can read the script.
  const code = await loadFile(script, async () => {
    const answer = await fetch(script);
    if (!answer.ok) throw new Error(`HTTP ${String(answer.status)}`);
    return answer.text();
  });
  const own = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- its constructors take no null, and the output gives none
  const browser = window as unknown as AudioBrowser;
  const voice = pageVoice(
    {
      start: () => new Worker(own, { type: "module" }),
      script,
      // The threads share their memory, which a browser permits only in a page with cross-origin isolation.
      module: crossOriginIsolated
        ? {
            url: new URL(AULA_VOICE_THREADS_MODULE, import.meta.url).href,
            threads: Math.min(MOST_THREADS, navigator.hardwareConcurrency),
          }
        : { url: new URL(AULA_VOICE_MODULE, import.meta.url).href, threads: null },
      output: soundOutput(browser, new URL(AULA_VOICE_WORKLET, import.meta.url).href),
      buffer: (samples) => {
        const buffer = new AudioBuffer({ length: samples.length, numberOfChannels: 1, sampleRate: AUDIO_RATE });
        buffer.copyToChannel(samples, 0);
        return buffer;
      },
      wait: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
    },
    options,
  );
  return voice.finally(() => {
    URL.revokeObjectURL(own);
  });
};
