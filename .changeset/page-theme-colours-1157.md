---
"@beff/aula": minor
"@beff/aula-cli": minor
---

The page of the player takes its colours from the theme of the video (#1157). The accent of the page (the selected tab, the chosen row, the times of the transcript, the focus ring) is `theme.page.accent` in the mode of the page, and the player box (the bars around the picture) is `theme.picture.background`. The soft accent of the chosen row is now 12 % of the accent on the page. Breaking: each colour of `theme.page` must be `"#RRGGBB"`, with a contrast of 4.5:1 or more on the page of its mode and on its chosen row; else the call that gives it is an error with the new code `accent-contrast`.
