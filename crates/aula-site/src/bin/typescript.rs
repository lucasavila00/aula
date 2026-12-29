//! Prints the types of a site as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/site.ts` of
//! packages/aula-engine.

use aula_contract::PinnedFile;
use aula_site::project::RunProject;
use aula_site::{PageData, SOUNDS_ID, SiteList, SoundList};
use aula_typescript::File;

fn main() {
    let mut file = File::default();
    file.add::<PageData>();
    file.add::<RunProject>();
    file.add::<SiteList>();
    file.add::<PinnedFile>();
    file.add::<SoundList>();
    file.constant(
        "SOUNDS_ID",
        "The id of the element with the `SoundList` of the page of `aula speak` and of `aula music`.",
        &SOUNDS_ID,
    );
    let imports = "import type { Location } from \"./interfaces/aula-engine-types.js\";\n";
    print!("{}", file.text("aula-site", imports));
}
