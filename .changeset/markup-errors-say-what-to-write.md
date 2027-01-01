---
"@beff/aula": patch
---

Each error of `m.MarkupText` says what is wrong and what to write.

**Before:** some errors had no hint, and two said another thing than the problem. `&nbsp;` gave "unknown entity &nbsp;" with no entity that aula takes. `<b><i>x</b></i>` gave "</b> closes no open <b>", with no word of the `<i>` that is still open. `<gradient to="#FF0000">` gave "the colour \"\" is not a hex colour".

**Now:** the error of an entity lists `&lt; &gt; &amp; &quot; &apos;`, or says to write the character itself. The error of a closing tag names the tag that is still open, or says to open the tag first. A `<gradient>` without `from` or `to` gives "<gradient> has no attribute \"from\"", with the form to write.
