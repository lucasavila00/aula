// Completes dist/ after `tsc -p tsconfig.build.json` (`pnpm build`, run before packing): the
// engine component (jco output: its `instantiate` function and its core wasm files), which tsc
// does not emit. src/load.ts finds the wasm files next to it, in dist/generated. Also the
// licenses of the third-party code and data in the component (dist/licenses/): eSpeak NG
// (GPL-3.0-or-later), misaki and spaCy (crates/aula-g2p/NOTICE), and the fonts (OFL).
import { cpSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
cpSync(join(PACKAGE, "src/generated"), join(PACKAGE, "dist/generated"), { recursive: true });

const ROOT = join(PACKAGE, "../..");
const LICENSES: Record<string, string> = {
  "aula-g2p-NOTICE.txt": "crates/aula-g2p/NOTICE",
  "espeak-ng-COPYING.txt": "crates/aula-g2p/espeak/COPYING",
  "fonts-OFL-NunitoSans.txt": "crates/aula-core/fonts/OFL.txt",
  "fonts-OFL-JetBrainsMono.txt": "crates/aula-core/fonts/OFL-JetBrainsMono.txt",
};
for (const [name, from] of Object.entries(LICENSES)) {
  cpSync(join(ROOT, from), join(PACKAGE, "dist/licenses", name));
}
