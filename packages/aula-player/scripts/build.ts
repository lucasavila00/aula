// `pnpm build`: makes the player full and the player lite in dist/site/, then the page of the sounds in
// dist/sounds/.
import { fileURLToPath } from "node:url";

import { build } from "vite";

import { appBuild, soundsBuild } from "../vite.ts";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const root = here("..");

await build({ ...appBuild({ root, outDir: here("../dist/site") }), configFile: false });
await build({ ...soundsBuild({ root, outDir: here("../dist/sounds") }), configFile: false });
