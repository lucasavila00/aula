//! Prints the contract as TypeScript. `scripts/contract.ts` of packages/aula-cloud-client writes it as
//! its `src/generated/contract.ts`.

fn main() {
    print!("{}", aula_cloud_contract::typescript());
}
