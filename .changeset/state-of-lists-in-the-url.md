---
"@beff/aula-cli": minor
---

The search, the filter, the page and the tab of each list of aula-cloud are in the URL.

**Before:** a reload kept the text of a search, and lost the filter, the page of the list and the open tab. A link could not have them.

**Now:** a reload, Back and a link show the same items, for example `/acme/activity?view=all&q=publish` and `/acme/projects/finance/drafts/maria-edit?tab=comments`. Each page of a list is a GET of its URL. Each tab of a draft and of a version is a link, so a middle click opens it in a new tab.
