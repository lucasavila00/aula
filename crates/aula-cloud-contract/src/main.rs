//! Prints the contract as TypeScript. The build of packages/aula-contract (its scripts/build.ts) keeps it, and
//! packages/aula-cloud-client copies it to its `src/generated/contract.ts`.

fn main() {
    print!("{}", aula_cloud_contract::typescript());
}
