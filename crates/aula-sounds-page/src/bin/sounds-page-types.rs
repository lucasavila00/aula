//! Prints the data of the page of the sounds as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/sounds-page.ts` of packages/aula-engine.

use aula_sounds_page::{SOUNDS_ID, SoundList};
use aula_typescript::File;

fn main() {
    let mut file = File::default();
    file.add::<SoundList>();
    file.constant(
        "SOUNDS_ID",
        "The id of the element with the `SoundList` of the page of `aula speak` and of `aula music`.",
        &SOUNDS_ID,
    );
    print!("{}", file.text("aula-sounds-page", ""));
}
