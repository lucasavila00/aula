---
"@beff/aula-cli": patch
---

The plan of `aula preview` is in `aula-runtime`, and no longer in `aula-check`.

**Before:** the crate of the checks also decided which pictures `aula preview` draws and on which contact sheets, and it had a second form of the timeline of a drawn chapter for this.

**Now:** the crate that runs the commands has this plan, and reads the same timeline as `aula build`. No output changes.
