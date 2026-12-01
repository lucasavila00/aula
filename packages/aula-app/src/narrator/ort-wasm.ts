// The WebAssembly file of ONNX Runtime Web that the tiny-voca worker downloads. Its size is
// pinned, so the download step can count it in its total from the start (the site sends it with
// gzip, so its Content-Length is not its size). ort-wasm.test.ts checks it against the file of
// the installed onnxruntime-web.

/** The size of `onnxruntime-web/ort-wasm-simd-threaded.wasm` in bytes. */
export const ORT_WASM_BYTES = 14_848_852;
