---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The packages ship the license texts of the Rust crates compiled into the engine wasm (#1609): `dist/licenses/rust-crates-LICENSES.txt` has each crate's name, version, license and license files. `aula site` writes the same file into `third-party-licenses/` of each site.
