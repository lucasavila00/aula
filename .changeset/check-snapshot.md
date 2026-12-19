---
"@beff/aula-cli": minor
---

`aula check --snapshot <file>` writes a JSON snapshot of the checked videos and their chapters: each video's `id`, `title`, `head` hash and chapters, and each chapter's `id`, `heading`, `fingerprint` and timeline `items`. The head hash covers the video's manifest data (title, description, narrator and music), title card scene and thumbnail scene; the fingerprint covers the chapter's scene, narration script and the bytes of the pictures and clips it shows. A draft video is not in the snapshot, and a check with an error writes no snapshot.
