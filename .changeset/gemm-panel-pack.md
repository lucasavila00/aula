---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

Pack the duration linear weights in K-block panels (ruy / XNNPACK style) so the Block gemm reads contiguous strips. The float add order stays the same.
