// An init script (`page.addInitScript(idleNarrators)`) that puts a fake that does nothing in
// place of both narrator workers: Vite's assets/worker-<hash>.js (Kokoro on WebGPU) and
// assets/tiny-voca-worker-<hash>.js. Other workers are real.
//
// The page makes the chosen narrator when it opens, and a new one at each choice (choice.ts):
// a narrator in the browser starts its worker then. Use it on a page that asks for no speech,
// so that no worker downloads a model, and so that the Kokoro worker does not stop the app
// where a test gives a fake WebGPU adapter only to the page (the worker has none). Playwright
// serializes the function into the page: it uses nothing from this module.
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
        /\/assets\/(?:tiny-voca-)?worker-[^/]*\.js$/.test(String(args[0]))
          ? new IdleNarrator()
          : Reflect.construct(real, args),
    }),
  });
}
