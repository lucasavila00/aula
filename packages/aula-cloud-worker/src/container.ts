// Stops a build Container without killing it at once: destroy() stops a Container with SIGKILL,
// which looks like an out-of-memory kill (exit code 137). A build ends with SIGTERM, waits for
// the main process to exit, and destroys the Container only if it still runs after 5 s.

const SIGTERM = 15;
const STOP_MS = 5_000;

/** Stops a build Container: sends SIGTERM, waits up to 5 s for it to exit, then destroys it if it
 * still runs. */
export async function stopContainer(
  container: Pick<Container, "running" | "signal" | "monitor" | "destroy">,
  waitMs?: number | null | undefined,
): Promise<void> {
  if (!container.running) return;
  container.signal(SIGTERM);
  const timeout = Promise.withResolvers<void>();
  const timer = setTimeout(() => {
    timeout.resolve();
  }, waitMs ?? STOP_MS);
  using clear = {
    [Symbol.dispose]: () => {
      clearTimeout(timer);
    },
  };
  await Promise.race([container.monitor(), timeout.promise]);
  if (container.running) await container.destroy();
}
