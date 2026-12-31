//! Prints the types of the narration as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/narration.ts` of packages/aula-engine.

use aula_contract::typescript::File;
use aula_narration::script::{Script, VideoText};

fn main() {
    let mut file = File::default();
    file.add::<VideoText>();
    file.add::<Script>();
    let imports = "\nimport type { Diagnostic, Location, SayPart } from \"./interfaces/aula-engine-types.js\";\n";
    print!("{}", file.text("aula-narration", imports));
}
