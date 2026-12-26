//! Prints the types of the narration as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/narration.ts` of packages/aula-engine.

use aula_narration::cue::{CueTime, MeasuredCue};
use aula_typescript::File;

fn main() {
    let mut file = File::default();
    file.add::<CueTime>();
    file.add::<MeasuredCue>();
    print!("{}", file.text("aula-narration", ""));
}
