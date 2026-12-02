// An init script (`page.addInitScript(idleNarrators)`) that puts a fake that does nothing in
// place of the narrator worker: Vite's assets/aula-voice-worker-<hash>.js. Other workers are real.
//
// The page makes its narrator when it opens (made.ts): a narrator in the browser starts its
// worker then. Use it on a page that asks for no speech, so that no worker downloads a model.
// Playwright serializes the function into the page: it uses nothing from this module.
export function idleNarrators(): void {
  class IdleNarrator extends EventTarget {
    postMessage(): void {
      // The test asks for no speech.
    }
    terminate(): void {
      // Nothing to stop.
    }
  }
  Object.defineProperty(window, "Worker", {
    value: new Proxy(Worker, {
      construct: (real, args: [URL | string, WorkerOptions?]) =>
        /\/assets\/aula-voice-worker-[^/]*\.js$/.test(String(args[0]))
          ? new IdleNarrator()
          : Reflect.construct(real, args),
    }),
  });
}
