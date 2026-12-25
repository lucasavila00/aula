---
"@beff/aula-cli": patch
---

The page of a prebuilt player loads with a skeleton in place of the loading card: the empty box of the video, with grey shapes for the title and the list. A spinner appears after 500 ms. The picture then takes the place of the skeleton, and nothing moves. It is the same in a site of `aula build --prebuilt`, on aula-cloud, in the card of a chat and in an embed. A page whose browser speaks keeps its card. Each page now paints before its stylesheet loads.
