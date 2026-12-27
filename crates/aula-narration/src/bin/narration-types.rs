//! Prints the types of the narration as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/narration.ts` of packages/aula-engine.

use aula_narration::chapters::{ChapterRead, ChapterStep};
use aula_narration::cue::MeasuredCue;
use aula_narration::script::{Script, VideoText};
use aula_typescript::File;

fn main() {
    let mut file = File::default();
    file.add::<ChapterRead>();
    file.add::<ChapterStep>();
    file.add::<MeasuredCue>();
    file.add::<VideoText>();
    file.add::<Script>();
    let imports = "\nimport type {
  ChapterText as WrittenChapter,
  Diagnostic,
  Location,
} from \"./interfaces/aula-engine-types.js\";
import type { Narration } from \"./interfaces/aula-engine-engine.js\";\n";
    print!("{}", file.text("aula-narration", imports));
}
