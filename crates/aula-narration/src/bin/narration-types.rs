//! Prints the types and the constants of the narration as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/narration.ts` of packages/aula-engine.

use aula_contract::typescript::using_contract;
use aula_narration::script::{Script, VideoText};
use aula_script::narration::ScriptOptions;
use serde_json::json;

fn main() {
    let mut file = using_contract("aula-narration");
    file.add::<VideoText>();
    file.add::<Script>();
    let ScriptOptions { speak_title, speak_headings, paragraph_pause, sentence_pause } =
        ScriptOptions::DEFAULT;
    file.constant(
        "DEFAULT_NARRATION",
        "The options of the default theme that decide the script.",
        &json!({
            "speakTitle": speak_title,
            "speakHeadings": speak_headings,
            "paragraphPauseSeconds": paragraph_pause,
            "sentencePauseSeconds": sentence_pause,
        }),
    );
    file.constant(
        "SMALLEST_PAUSE",
        "The shortest pause between two paragraphs or two sentences, in seconds.",
        &json!(ScriptOptions::SMALLEST),
    );
    let imports = "\nimport type { Diagnostic, Location, SayPart } from \"./interfaces/aula-engine-types.js\";\n";
    print!("{}", file.text(imports));
}
