//! Prints the contract as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) keeps it, and
//! packages/aula-cloud-client copies it to its `src/generated/contract.ts`.

fn main() {
    print!("{}", aula_cloud_contract::typescript());
}
