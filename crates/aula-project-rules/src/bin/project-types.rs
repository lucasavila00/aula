//! Prints the types of a project as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/project.ts` of packages/aula-engine.

use aula_project_rules::project::RunProject;
use aula_typescript::File;

fn main() {
    let mut file = File::default();
    file.add::<RunProject>();
    let imports = "\nimport type { NarrationLanguage } from \"./contract.ts\";
import type { Location } from \"./interfaces/aula-engine-types.js\";\n";
    print!("{}", file.text("aula-project-rules", imports));
}
