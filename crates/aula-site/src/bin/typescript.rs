//! Prints the types of a site as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/site.ts` of
//! packages/aula-engine.

use aula_contract::PinnedFile;
use aula_site::project::RunProject;
use aula_site::{PageData, SiteList};
use aula_typescript::File;

fn main() {
    let mut file = File::default();
    file.add::<PageData>();
    file.add::<RunProject>();
    file.add::<SiteList>();
    file.add::<PinnedFile>();
    let imports = "import type { Location } from \"./interfaces/aula-engine-types.js\";\n";
    print!("{}", file.text("aula-site", imports));
}
