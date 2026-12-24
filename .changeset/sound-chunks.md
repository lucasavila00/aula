---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

A page with prebuilt voices asks for the final sound of a chapter in chunks of 10 seconds, and does not wait for the full chapter. It plays when the first 2 seconds are there. A seek asks for the sound at the new place first.

The web host of a site of `aula build --prebuilt` must answer range requests (`206`).
