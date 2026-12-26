//! Prints the types of a command as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/command.ts` of
//! packages/aula-engine.

use aula_command::Command;
use aula_typescript::File;

fn main() {
    let mut file = File::default();
    file.add::<Command>();
    print!("{}", file.text("aula-command", ""));
}
