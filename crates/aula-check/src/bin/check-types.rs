//! Prints the types of the check as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/check.ts` of packages/aula-engine.

use aula_check::types::{
    CheckEnd, CheckOptions, CheckRun, CheckedChapter, PreviewCheck, PreviewTiming, SnapshotVideo,
};
use aula_typescript::File;

fn main() {
    let mut file = File::default();
    file.add::<CheckedChapter>();
    file.add::<CheckOptions>();
    file.add::<CheckRun>();
    file.add::<CheckEnd>();
    file.add::<PreviewCheck>();
    file.add::<PreviewTiming>();
    file.add::<SnapshotVideo>();
    let imports = "\nimport type {
  ChapterText as WrittenChapter,
  Diagnostic,
  Location,
} from \"./interfaces/aula-engine-types.js\";
import type { Narration } from \"./interfaces/aula-engine-engine.js\";\n";
    print!("{}", file.text("aula-check", imports));
}
