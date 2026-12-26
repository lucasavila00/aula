//! Prints the types of the narration as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/narration.ts` of packages/aula-engine.

use aula_narration::chapters::{
    ChapterCheck, ChapterDraws, ChapterRead, ChapterStep, CheckedChapters,
};
use aula_narration::cue::MeasuredCue;
use aula_narration::script::{Script, VideoText};
use aula_typescript::File;

fn main() {
    let mut file = File::default();
    file.add::<ChapterCheck>();
    file.add::<ChapterDraws>();
    file.add::<ChapterRead>();
    file.add::<ChapterStep>();
    file.add::<CheckedChapters>();
    file.add::<MeasuredCue>();
    file.add::<VideoText>();
    file.add::<Script>();
    let imports = "\nimport type {
  ChapterText as WrittenChapter,
  Diagnostic,
  Location,
} from \"./interfaces/aula-engine-types.js\";\n";
    print!("{}", file.text("aula-narration", imports));
}
