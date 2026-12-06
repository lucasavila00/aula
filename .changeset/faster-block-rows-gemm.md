---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

Make the duration-model `block_rows` micro-kernel faster on wasm. The 4-row panel uses named accumulators for better register use. The float add tree stays the same (bit-exact).
