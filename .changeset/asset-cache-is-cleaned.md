---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

aula removes old speech and old times from the asset cache.

**Before:** each sentence that a command spoke stayed in the asset cache with no end, and its folders only became larger.

**Now:** the background process, and the server of aula-cloud, clean the folders of the results every 10 minutes. The speech of a sentence goes when no command used it for 90 days, and its times go after 30 days. The speech takes 10 GB at most, and the times take 500 MB at most for each folder. The files that aula downloads stay.
