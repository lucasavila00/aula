//! Prints the types and the constants of the narration as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/narration.ts` of packages/aula-engine.

use aula_contract::typescript::File;
use aula_narration::script::{Script, VideoText};
use aula_script::narration::Pauses;
use serde_json::json;

fn main() {
    let mut file = File::default();
    file.add::<VideoText>();
    file.add::<Script>();
    let Pauses { paragraphs, sentences } = Pauses::DEFAULT;
    file.constant(
        "DEFAULT_PAUSES",
        "The pauses of the default theme.",
        &json!({ "paragraphPauseSeconds": paragraphs, "sentencePauseSeconds": sentences }),
    );
    let imports = "\nimport type { Diagnostic, Location, SayPart } from \"./interfaces/aula-engine-types.js\";\n";
    print!("{}", file.text("aula-narration", imports));
}
