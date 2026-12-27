---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula export --resolution 2160` stops at once when aula can use less than 8 GB of memory.

**Before:** a 4K export with little memory started, and made one or two chapters at a time. It could take hours.

**Now:** it is the error `not-enough-memory`, before any other work. The error says where the limit is set. With `--ignore-memory`, the export goes on. The built-in limit is 4 GB, so a 4K export needs a larger `limits.maxMemoryGigabytes` or this option.
