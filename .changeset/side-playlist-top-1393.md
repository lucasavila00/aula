---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The side column of the page (#1393) shows the playlist box first, above the title block of the video: the series, then the video, then the errors, the tab bar and the panel, in each layout. In the narrow, medium and short layouts the side column follows the player, so the playlist box comes directly after the player. The playlist box itself does not change. Patch, as in #1345: a user-visible change of the page, which the published packages ship.
