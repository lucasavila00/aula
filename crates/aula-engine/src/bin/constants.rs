//! Prints the constants of the engine (`aula_engine::constants`) as JSON. The build of the
//! TypeScript package (packages/aula-engine/scripts/engine-build.ts) writes them as
//! `src/generated/constants.ts`.

fn main() {
    println!("{}", aula_engine::constants());
}
