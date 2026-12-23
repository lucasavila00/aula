//! Prints the contract as TypeScript. The build of the TypeScript packages
//! (packages/aula-engine/scripts/engine-build.ts) writes it as `src/generated/contract.ts` of
//! packages/aula-cloud-client.

fn main() {
    print!("{}", aula_cloud_contract::typescript());
}
