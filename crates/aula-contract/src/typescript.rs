//! The TypeScript files that the crates write with [`aula_typescript`] from their Rust types and constants.
//! `pnpm install` and `pnpm build:engine` run a program of
//! each crate that has such types (`scripts/engine-build.ts` of `packages/aula-engine`, `scripts/build.ts` of `packages/aula-contract` and of `packages/aula-voice`,
//! `scripts/contract.ts` of `packages/aula-cloud-client`), and Git does not keep the files:
//!
//! | Crate | File |
//! | --- | --- |
//! | `aula-contract` | `packages/aula-contract/src/generated/contract.ts` |
//! | `aula-site` | `packages/aula-engine/src/generated/site.ts` |
//! | `aula-narration` | `packages/aula-engine/src/generated/narration.ts` |
//! | `aula-check` | `check.ts` in `packages/aula-engine/src/generated/` |
//! | `aula-text-voice` | `packages/aula-voice/src/generated/text-voice.ts` |
//! | `aula-cloud-contract` | `packages/aula-cloud-client/src/generated/contract.ts` |
//!
//! Beff makes the parsers from the types.
//!
//! One package only declares a type: a file of another package imports the types of the contract from `aula-contract`
//! ([`using_contract`]). `@beff/aula-voice` ships its file on npm, where it cannot import a private package, so that file
//! has its own copy ([`file()`]).

use aula_typescript::File;

use crate::{
    BuildJson, PageMessage, PlayFile, PlayerMessage, SnapshotVideo, SoundList, Start, VideoTimes,
};

/// A file with no types, which the crate `from` writes.
#[must_use]
pub fn file(from: &str) -> File {
    File::new(&format!(
        "Written by crates/{from} from its Rust types.\nDo not edit: `pnpm build:engine` replaces it."
    ))
}

/// The file of the package `aula-contract`, with each type of the contract.
#[must_use]
pub fn contract() -> File {
    let mut file = file("aula-contract");
    file.add::<BuildJson>();
    file.add::<PlayFile>();
    file.add::<SnapshotVideo>();
    file.add::<VideoTimes>();
    file.add::<Start>();
    file.add::<PlayerMessage>();
    file.add::<PageMessage>();
    file.add::<SoundList>();
    file
}

/// A file of a package that uses `aula-contract`, which the crate `from` writes: it imports the types of the contract from
/// there, and does not declare them again.
#[must_use]
pub fn using_contract(from: &str) -> File {
    let mut file = file(from);
    file.import("aula-contract", contract().names());
    file
}
