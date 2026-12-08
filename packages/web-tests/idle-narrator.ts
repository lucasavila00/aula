// A fake narrator that does nothing (`fakeNarrator(page, idleNarrators)`, narrator-swap.ts). Use it
// on a page that asks for no speech, so that no worker downloads a model.
//
// Playwright serializes the function into the page: it uses nothing from this module.
export function idleNarrators(): void {
  window.aulaNarrator = () => undefined;
}
