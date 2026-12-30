//! Prints the types of a project as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/project.ts` of packages/aula-engine.

use aula_contract::typescript::File;
use aula_project_rules::project::RunProject;

fn main() {
    let mut file = File::default();
    file.add::<RunProject>();
    let imports = "\nimport type { Location, NarrationLanguage } from \"./interfaces/aula-engine-types.js\";\n";
    print!("{}", file.text("aula-project-rules", imports));
}
