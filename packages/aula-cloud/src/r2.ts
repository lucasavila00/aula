// Whether R2 has an object, with Wrangler: `wrangler r2 object get --pipe` exits with 0 when the
// bucket has the key, and with 1 when it does not. Its output is no answer: for a missing key it
// writes an empty line to stdout too.
import { spawn } from "node:child_process";

/** Whether `bucket` has `key`, with `wrangler` (Node and the script of Wrangler), run in `cwd` (a
 * Wrangler project). */
export function has(
  wrangler: readonly [node: string, script: string],
  cwd: string,
  bucket: string,
  key: string,
  where: "--local" | "--remote",
  env: NodeJS.ProcessEnv,
): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(wrangler[0], [wrangler[1], "r2", "object", "get", `${bucket}/${key}`, "--pipe", where], {
      cwd,
      env,
      stdio: "ignore",
    });
    child.on("exit", (code) => resolve(code === 0));
  });
}
