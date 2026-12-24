---
"@beff/aula-cli": minor
---

`aula diff` writes one Rust type, `SnapshotDiff`, with serde, and aula-cloud uses the same type for its Changes. Each video and each chapter of the JSON has all its fields. `head` of a video is `true` or `false`: its title card, its thumbnail or its settings changed.
