---
"@beff/aula-cli": patch
---

The tiny-voca narrator of the web app downloads ONNX Runtime's WebAssembly file at the same time as the model and the phonemizer tables, not after them. The download step counts all three files.
