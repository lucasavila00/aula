---
"@beff/aula-cli": patch
---

The tiny-voca narrator's download line shows the full total from the start: "downloading the narrator, 0 of 39 MB". Before, it started at "0 of 3 MB", and the total grew as each file's response arrived. The sizes of the three files (the model, the phonemizer tables and the ONNX Runtime WebAssembly file) are pinned, so the narrator knows the total before it downloads.
