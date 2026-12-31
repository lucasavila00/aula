//! Prints the types of the JSON of the module as TypeScript. The build of `@beff/aula-voice`
//! (packages/aula-voice/scripts/build.ts) writes it as `src/generated/text-voice.ts`.

use aula_contract::typescript::File;
use aula_text_voice::{ModelFile, Reading, SpokenText, VoiceOptions};

fn main() {
    let mut file = File::default();
    file.add::<VoiceOptions>();
    file.add::<Reading>();
    file.add::<SpokenText>();
    file.add::<ModelFile>();
    print!("{}", file.text("aula-text-voice", ""));
}
