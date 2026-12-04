---
"@beff/aula": patch
---

Read `tagger.bin` little-endian `f32` weights directly from `&'static [u8]` instead of copying 6.28 MB into `Vec<f32>` at `G2p::new()`.
