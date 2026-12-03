---
"@beff/aula": patch
---

The narrator no longer reads a number pair with a leading zero as a fraction (issue #523). `03/04` was "three quarters"; it is now "zero three slash zero four". A leading zero marks a date or a code, so each digit is said as it is written, with "slash" between the two parts. `3/4` is still "three quarters".
